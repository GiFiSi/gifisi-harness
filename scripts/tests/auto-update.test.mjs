// Tests for scripts/auto-update.mjs: a real pull-and-reinstall from a local origin, and the
// daily-task commands with the system scheduler stubbed.
import assert from "node:assert/strict";
import { spawnSync } from "../lib/proc.mjs";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { TASK_NAME, disable, enable, isEnabled, runUpdate } from "../auto-update.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const git = (cwd, ...args) => {
  const r = spawnSync("git", ["-c", "user.name=test", "-c", "user.email=test@example.invalid", "-C", cwd, ...args], { encoding: "utf8" });
  assert.equal(r.status, 0, `git ${args.join(" ")}: ${r.stderr}`);
  return r.stdout.trim();
};
const node = (...args) => spawnSync(process.execPath, args, { encoding: "utf8" });

test("run pulls a new commit from the source's origin and reinstalls it", (t) => {
  const base = mkdtempSync(path.join(os.tmpdir(), "gifisi-autoupdate-"));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const origin = path.join(base, "origin.git");
  const source = path.join(base, "source");
  const other = path.join(base, "other");
  const home = path.join(base, "home");
  // CI checks out a detached, shallow merge commit, which cannot be pushed or cloned as a branch.
  // Seed a fresh repository with the tracked files instead, so the origin has a real main.
  const seed = path.join(base, "seed");
  for (const rel of git(ROOT, "ls-files").split("\n").filter(Boolean)) {
    mkdirSync(path.dirname(path.join(seed, rel)), { recursive: true });
    copyFileSync(path.join(ROOT, rel), path.join(seed, rel));
  }
  git(seed, "init", "--quiet");
  git(seed, "add", "-A");
  git(seed, "commit", "--quiet", "-m", "seed");
  git(base, "init", "--quiet", "--bare", origin);
  git(seed, "push", "--quiet", origin, "HEAD:refs/heads/main");
  git(origin, "symbolic-ref", "HEAD", "refs/heads/main");
  git(base, "clone", "--quiet", origin, source);
  git(base, "clone", "--quiet", origin, other);
  assert.equal(node(path.join(source, "scripts", "sync-harnesses.mjs"), "--global", "--home", home, "--hooks").status, 0);
  const installed = JSON.parse(readFileSync(path.join(home, ".gifisi-harness", "source.json"), "utf8"));
  assert.equal(installed.commit, git(source, "rev-parse", "HEAD"));

  writeFileSync(path.join(other, "core", "playbooks", "bug-fix.md"), `${readFileSync(path.join(other, "core", "playbooks", "bug-fix.md"), "utf8")}\nUpdated upstream.\n`);
  git(other, "commit", "--quiet", "-am", "upstream change");
  git(other, "push", "--quiet", "origin", "HEAD:main");
  const latest = git(other, "rev-parse", "HEAD");

  const result = node(path.join(home, ".gifisi-harness", "scripts", "auto-update.mjs"), "run");
  assert.equal(result.status, 0, result.stdout + result.stderr);
  const after = JSON.parse(readFileSync(path.join(home, ".gifisi-harness", "source.json"), "utf8"));
  assert.equal(after.commit, latest);
  assert.equal(after.hooks, true, "the reinstall keeps --hooks");
  assert.match(readFileSync(path.join(home, ".gifisi-harness", "core", "playbooks", "bug-fix.md"), "utf8"), /Updated upstream\./);
});

test("run without a source record fails with a plain message", () => {
  const result = node(path.join(ROOT, "scripts", "auto-update.mjs"), "run");
  assert.equal(result.status, 1);
  assert.match(result.stdout, /no source\.json/);
});

// Offline, the pull fails; the reinstall from the local checkout must still run, because it is what
// repairs a stale or half-removed pack in the installed home.
test("run reinstalls from the local checkout even when the pull fails", (t) => {
  const home = mkdtempSync(path.join(os.tmpdir(), "gifisi-autoupdate-offline-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const root = path.join(home, ".gifisi-harness");
  mkdirSync(root, { recursive: true });
  writeFileSync(path.join(root, "source.json"), JSON.stringify({ source: ROOT, commit: null, repo: null, hooks: false }));
  const calls = [];
  const exec = (cmd, args) => {
    calls.push([cmd, ...args].join(" "));
    if (cmd === "git") return { status: 1, out: "fatal: unable to access origin" };
    return { status: 0, out: "gifisi-harness: global done" };
  };
  const result = runUpdate({ root, exec });
  assert.ok(calls.some((c) => c.includes("sync-harnesses.mjs") && c.includes("--global")), "the reinstall ran");
  assert.equal(result.ok, true);
  assert.match(result.message, /pull failed/);
});

function fakeScheduler() {
  const state = { crontab: null, tasks: new Set(), calls: [] };
  const exec = (cmd, args, input) => {
    state.calls.push([cmd, ...args]);
    if (cmd === "schtasks") {
      const name = args[args.indexOf("/TN") + 1];
      if (args[0] === "/Create") state.tasks.add(name);
      if (args[0] === "/Delete") state.tasks.delete(name);
      return { status: args[0] === "/Query" && !state.tasks.has(name) ? 1 : 0, out: "" };
    }
    if (args[0] === "-l") return state.crontab === null ? { status: 1, out: "no crontab" } : { status: 0, out: state.crontab };
    state.crontab = input;
    return { status: 0, out: "" };
  };
  return { state, exec };
}

test("enable and disable add and remove one daily task on Windows", () => {
  const { state, exec } = fakeScheduler();
  enable({ exec, platform: "win32" });
  const create = state.calls.find((c) => c[1] === "/Create");
  assert.deepEqual(create.slice(0, 8), ["schtasks", "/Create", "/F", "/SC", "DAILY", "/ST", "12:00", "/TN"]);
  assert.match(create.at(-1), /auto-update\.mjs" run$/);
  assert.match(create.at(-1), /^"[^"]*\\System32\\conhost\.exe" --headless "[^"]+" "/, "the task runs node through a headless console, so no window opens");
  assert.equal(isEnabled({ exec, platform: "win32" }), true);
  disable({ exec, platform: "win32" });
  assert.equal(isEnabled({ exec, platform: "win32" }), false);
  assert.ok(state.tasks.size === 0 && TASK_NAME);
});

test("the backup task is its own daily task: turning it off leaves the update task alone", async () => {
  const { scheduleDaily, unscheduleDaily, isScheduled } = await import("../auto-update.mjs");
  for (const platform of ["win32", "linux"]) {
    const { exec } = fakeScheduler();
    enable({ exec, platform });
    scheduleDaily({ name: "gifisi-harness-backup", script: "/h/scripts/backup.mjs", args: ["daily"], time: "13:00", exec, platform });
    assert.equal(isScheduled({ name: "gifisi-harness-backup", exec, platform }), true, platform);
    unscheduleDaily({ name: "gifisi-harness-backup", exec, platform });
    assert.equal(isScheduled({ name: "gifisi-harness-backup", exec, platform }), false, platform);
    assert.equal(isEnabled({ exec, platform }), true, `${platform}: the update task survives`);
  }
});

test("enable keeps other cron lines, never duplicates its own, and disable removes only its own", () => {
  const { state, exec } = fakeScheduler();
  state.crontab = "0 1 * * * backup.sh";
  enable({ exec, platform: "linux" });
  enable({ exec, platform: "linux" });
  const lines = state.crontab.trim().split("\n");
  assert.equal(lines.length, 2);
  assert.equal(lines[0], "0 1 * * * backup.sh");
  assert.match(lines[1], /^0 12 \* \* \* ".+" ".+auto-update\.mjs" run/);
  assert.equal(isEnabled({ exec, platform: "linux" }), true);
  disable({ exec, platform: "linux" });
  assert.equal(state.crontab.trim(), "0 1 * * * backup.sh");
});
