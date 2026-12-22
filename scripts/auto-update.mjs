#!/usr/bin/env node
// Keep a global install current without anyone remembering to update it.
//   node auto-update.mjs run       install the remote main of the source's origin (never the working tree)
//   node auto-update.mjs enable    run "run" once a day (Windows Task Scheduler, or cron elsewhere)
//   node auto-update.mjs disable   remove that daily task
//   node auto-update.mjs status    show the source, the installed commit and whether the task exists
// Run it from the installed copy (<home>/.gifisi-harness/scripts/). It reads source.json, which the
// global install writes, and reinstalls with the same flags (--hooks when the install had them).
import { execFileSync, spawnSync } from "./lib/proc.mjs";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { HARNESS_ROOT, isMain, stateDir, toPosix } from "./lib/paths.mjs";
import { SOURCE_FILE } from "./lib/update-check.mjs";

export const TASK_NAME = process.env.GIFISI_TASK_NAME || "gifisi-harness-update";

const defaultExec = (cmd, args, input) => {
  const result = spawnSync(cmd, args, { encoding: "utf8", input, env: { ...process.env, GIT_TERMINAL_PROMPT: "0" }, stdio: [input === undefined ? "ignore" : "pipe", "pipe", "pipe"] });
  return { status: result.status ?? 1, out: `${result.stdout ?? ""}${result.stderr ?? ""}`.trim() };
};

export function readSource(root = HARNESS_ROOT) {
  try {
    const source = JSON.parse(readFileSync(path.join(root, SOURCE_FILE), "utf8"));
    return source?.source ? source : null;
  } catch {
    return null;
  }
}

function log(line) {
  try {
    mkdirSync(stateDir(), { recursive: true });
    appendFileSync(path.join(stateDir(), "auto-update.log"), `${new Date().toISOString()} ${line}\n`);
  } catch {
    // Logging never stops an update.
  }
}

// Reinstall from remote main only. The source checkout is where the install came from and where the
// remote URL is read; its working tree and current branch are never installed, so uncommitted files
// and unmerged branches cannot reach the installed home. Main is cloned into a temp directory and
// installed from there. When it cannot be fetched, nothing is installed. Returns { ok, message }.
export function runUpdate({ root = HARNESS_ROOT, exec = defaultExec } = {}) {
  const source = readSource(root);
  if (!source) return { ok: false, message: `no ${SOURCE_FILE} in ${toPosix(root)}; reinstall with install.sh --global` };
  if (!existsSync(path.join(source.source, "scripts", "sync-harnesses.mjs"))) {
    return { ok: false, message: `source checkout not found at ${source.source}` };
  }
  const remote = exec("git", ["-C", source.source, "remote", "get-url", "origin"]);
  if (remote.status !== 0 || !remote.out) return { ok: false, message: `could not fetch remote main, nothing installed: no origin remote in ${source.source}` };
  const tmp = mkdtempSync(path.join(os.tmpdir(), "gifisi-update-"));
  try {
    const clone = path.join(tmp, "main");
    const fetched = exec("git", ["clone", "--quiet", "--depth", "1", "--branch", "main", remote.out, clone]);
    if (fetched.status !== 0) return { ok: false, message: `could not fetch remote main, nothing installed: ${fetched.out}` };
    const home = path.dirname(path.resolve(root));
    const install = exec(process.execPath, [
      path.join(clone, "scripts", "sync-harnesses.mjs"), "--global", "--home", home, "--record-source", source.source, ...(source.hooks ? ["--hooks"] : []),
    ]);
    if (install.status !== 0) return { ok: false, message: `install failed: ${install.out}` };
    return { ok: true, message: install.out.split("\n").at(-1) };
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

// One daily task per name, shared by the update and the backup catch-up. Each task keeps its own
// name (and cron mark), so turning one off never touches the other.
export function scheduleDaily({ name, script, args = [], time = "12:00", exec = defaultExec, platform = process.platform }) {
  const node = process.execPath;
  if (platform === "win32") {
    // An interactive task that starts node.exe directly opens a console window; a headless
    // conhost gives node its console without one.
    const conhost = path.win32.join(process.env.SystemRoot || "C:\\Windows", "System32", "conhost.exe");
    const run = [`"${conhost}"`, "--headless", `"${node}"`, `"${script}"`, ...args].join(" ");
    return exec("schtasks", ["/Create", "/F", "/SC", "DAILY", "/ST", time, "/TN", name, "/TR", run]);
  }
  const mark = `# ${name}`;
  const [hour, minute] = time.split(":").map(Number);
  const current = exec("crontab", ["-l"]);
  const kept = current.status === 0 ? current.out.split("\n").filter((l) => l && !l.endsWith(mark)) : [];
  const line = `${minute} ${hour} * * * "${node}" "${script}" ${args.join(" ")} >/dev/null 2>&1 ${mark}`;
  return exec("crontab", ["-"], `${[...kept, line].join("\n")}\n`);
}

export function unscheduleDaily({ name, exec = defaultExec, platform = process.platform }) {
  if (platform === "win32") return exec("schtasks", ["/Delete", "/F", "/TN", name]);
  const current = exec("crontab", ["-l"]);
  if (current.status !== 0) return { status: 0, out: "no crontab" };
  const kept = current.out.split("\n").filter((l) => l && !l.endsWith(`# ${name}`));
  return exec("crontab", ["-"], kept.length ? `${kept.join("\n")}\n` : "");
}

export function isScheduled({ name, exec = defaultExec, platform = process.platform }) {
  if (platform === "win32") return exec("schtasks", ["/Query", "/TN", name]).status === 0;
  const current = exec("crontab", ["-l"]);
  return current.status === 0 && current.out.split("\n").some((l) => l.endsWith(`# ${name}`));
}

export function enable({ root = HARNESS_ROOT, exec = defaultExec, platform = process.platform } = {}) {
  return scheduleDaily({ name: TASK_NAME, script: path.join(root, "scripts", "auto-update.mjs"), args: ["run"], exec, platform });
}

export function disable({ exec = defaultExec, platform = process.platform } = {}) {
  return unscheduleDaily({ name: TASK_NAME, exec, platform });
}

export function isEnabled({ exec = defaultExec, platform = process.platform } = {}) {
  return isScheduled({ name: TASK_NAME, exec, platform });
}

function main(argv = process.argv.slice(2)) {
  const command = argv[0];
  if (command === "run") {
    const result = runUpdate();
    log(`${result.ok ? "ok" : "fail"} ${result.message}`);
    console.log(`auto-update: ${result.ok ? "ok" : "failed"} ${result.message}`);
    return result.ok ? 0 : 1;
  }
  if (command === "enable" || command === "disable") {
    const result = command === "enable" ? enable() : disable();
    console.log(`auto-update: ${command} ${result.status === 0 ? "done" : `failed: ${result.out}`}`);
    return result.status === 0 ? 0 : 1;
  }
  if (command === "status") {
    const source = readSource();
    const head = source ? (() => { try { return execFileSync("git", ["-C", source.source, "rev-parse", "HEAD"], { encoding: "utf8" }).trim(); } catch { return null; } })() : null;
    console.log(JSON.stringify({ source: source?.source ?? null, installed: source?.commit ?? null, sourceHead: head, dailyTask: isEnabled() }, null, 2));
    return 0;
  }
  console.error("usage: node auto-update.mjs <run|enable|disable|status>");
  return 1;
}

if (isMain(import.meta.url)) process.exitCode = main();
