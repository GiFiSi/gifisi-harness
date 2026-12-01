// Tests for scripts/backup.mjs and the Stop hook that starts it: a local project's history reaches
// its own copy, survives the loss of the project folder, and is never overwritten by force.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

function setup(t) {
  const base = mkdtempSync(path.join(os.tmpdir(), "gifisi-backup-"));
  t.after(() => rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  const env = { ...process.env, GIFISI_STATE_DIR: path.join(base, "state"), GIFISI_BACKUP_DIR: path.join(base, "copies"), GIFISI_UPDATE_CHECK: "0" };
  const git = (dir, ...args) => {
    const r = spawnSync("git", ["-C", dir, "-c", "user.name=T", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", "-c", "tag.gpgsign=false", ...args], { encoding: "utf8" });
    return r.stdout.trim();
  };
  const project = (rel) => {
    const dir = path.join(base, rel);
    mkdirSync(dir, { recursive: true });
    git(dir, "init", "-q", "-b", "main");
    return dir;
  };
  const commit = (dir, file, text) => {
    writeFileSync(path.join(dir, file), text);
    git(dir, "add", "-A");
    git(dir, "commit", "-q", "-m", `${file}: ${text}`);
    return git(dir, "rev-parse", "HEAD");
  };
  const backup = (...args) => spawnSync(process.execPath, [path.join(ROOT, "scripts", "backup.mjs"), ...args], {
    encoding: "utf8", env: { ...env, GIT_AUTHOR_NAME: "T", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "T", GIT_COMMITTER_EMAIL: "t@example.com" },
  });
  return { base, env, git, project, commit, backup };
}

test("a backed-up project folder that is deleted comes back whole from its copy", (t) => {
  const { base, git, project, commit, backup } = setup(t);
  const dir = project("relatorio");
  commit(dir, "vendas.py", "print(1)");
  const last = commit(dir, "vendas.py", "print(2)");
  const run = backup("run", dir);
  assert.equal(run.status, 0, run.stdout + run.stderr);
  assert.match(run.stdout, /copied to .*copies/);

  rmSync(dir, { recursive: true, force: true });
  const back = backup("restore", dir);
  assert.equal(back.status, 0, back.stdout + back.stderr);
  assert.equal(git(dir, "rev-parse", "HEAD"), last);
  assert.equal(readFileSync(path.join(dir, "vendas.py"), "utf8"), "print(2)");
  const copy = path.join(base, "copies", readFileSync(path.join(base, "state", "backups.json"), "utf8").match(/relatorio-[0-9a-f]{8}\.git/)[0]);
  assert.equal(spawnSync("git", ["-C", copy, "fsck", "--no-progress"]).status, 0, "the copy passes git fsck");
});

test("two folders with the same name keep separate copies", (t) => {
  const { git, project, commit, backup } = setup(t);
  const a = project("clientA/relatorio");
  const b = project("clientB/relatorio");
  const headA = commit(a, "a.txt", "A");
  const headB = commit(b, "b.txt", "B");
  assert.equal(backup("run", a).status, 0);
  assert.equal(backup("run", b).status, 0);
  rmSync(a, { recursive: true, force: true });
  rmSync(b, { recursive: true, force: true });
  assert.equal(backup("restore", a).status, 0);
  assert.equal(backup("restore", b).status, 0);
  assert.equal(git(a, "rev-parse", "HEAD"), headA);
  assert.equal(git(b, "rev-parse", "HEAD"), headB);
});

test("a rewritten branch never overwrites the copy; the new history goes beside it", (t) => {
  const { base, git, project, commit, backup } = setup(t);
  const dir = project("app");
  commit(dir, "a.txt", "one");
  const original = commit(dir, "a.txt", "two");
  assert.equal(backup("run", dir).status, 0);
  git(dir, "commit", "-q", "--amend", "-m", "rewritten");
  const run = backup("run", dir);
  assert.equal(run.status, 0, run.stdout + run.stderr);
  assert.match(run.stdout, /rewritten branches kept beside the old ones: main/);
  const copy = path.join(base, "copies", readFileSync(path.join(base, "state", "backups.json"), "utf8").match(/app-[0-9a-f]{8}\.git/)[0]);
  assert.equal(git(copy, "rev-parse", "refs/heads/main"), original, "the copy's main still has the old history");
  assert.match(git(copy, "for-each-ref", "--format=%(refname)", "refs/heads/gifisi-diverged"), /gifisi-diverged\/.+\/main/);
});

test("a project on a server remote is not copied again, and the daily run tags only what changed", (t) => {
  const { git, project, commit, backup } = setup(t);
  const hosted = project("hosted");
  commit(hosted, "a.txt", "x");
  git(hosted, "remote", "add", "origin", "https://github.com/someone/hosted.git");
  assert.match(backup("run", hosted).stdout, /already copied off this machine by remote origin/);

  const local = project("local");
  commit(local, "a.txt", "x");
  assert.equal(backup("run", local).status, 0);
  assert.equal(backup("daily").status, 0);
  assert.match(git(local, "tag", "-l", "gifisi-restore/*"), /-daily$/);
  assert.equal(backup("daily").status, 0);
  assert.equal(git(local, "tag", "-l", "gifisi-restore/*").split("\n").length, 1, "no second daily tag without a new commit");
});

test("a clean repository is copied to the backup after the turn ends", async (t) => {
  const { base, env, git, project, commit } = setup(t);
  const { installGlobal } = await import("../sync-harnesses.mjs");
  const home = path.join(base, "home");
  installGlobal(home, { out: () => {} });
  const hook = path.join(home, ".gifisi-harness", "scripts", "checkpoint-hook.mjs");
  assert.ok(existsSync(hook), "the installed copy exists");
  const dir = project("loja");
  const last = commit(dir, "index.html", "<h1>oi</h1>");
  const stop = spawnSync(process.execPath, [hook], {
    input: JSON.stringify({ hook_event_name: "Stop", session_id: "s1", cwd: dir, stop_hook_active: false }), encoding: "utf8", env,
  });
  assert.equal(stop.status, 0);
  assert.equal(stop.stdout.trim(), "", "a clean tree ends the turn normally");
  // The detached backup records the project last, so a recorded head means it has finished.
  const registry = path.join(base, "state", "backups.json");
  for (let i = 0; i < 600 && !(existsSync(registry) && readFileSync(registry, "utf8").includes(last)); i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  const copy = copyOf(base, "loja");
  assert.equal(git(copy, "rev-parse", "refs/heads/main"), last, "the backup copy received the commit");
  assert.equal(git(dir, "status", "--porcelain"), "");
});

const copyOf = (base, name) => {
  const registry = readFileSync(path.join(base, "state", "backups.json"), "utf8");
  return path.join(base, "copies", registry.match(new RegExp(`${name}-[0-9a-f]{8}\\.git`))[0]);
};

test("the project's own remotes are left exactly as they were", (t) => {
  const { base, git, project, commit, backup } = setup(t);
  const dir = project("p1");
  commit(dir, "a.txt", "x");
  const mine = path.join(base, "mine.git");
  git(dir, "remote", "add", "gifisi-backup", mine);
  assert.equal(backup("run", dir).status, 0);
  assert.equal(git(dir, "remote", "get-url", "gifisi-backup"), mine);
  assert.equal(git(dir, "remote").split("\n").length, 1, "no remote added");
});

test("backups running at the same time invent no rewritten branches and all end well", async (t) => {
  const { base, env, git, project, commit } = setup(t);
  const dir = project("busy");
  commit(dir, "a.txt", "x");
  for (let i = 0; i < 12; i += 1) git(dir, "branch", `b${i}`);
  const { spawn } = await import("node:child_process");
  const runs = Array.from({ length: 4 }, () => new Promise((resolve) => {
    const child = spawn(process.execPath, [path.join(ROOT, "scripts", "backup.mjs"), "run", dir], { env });
    let out = "";
    child.stdout.on("data", (d) => { out += d; });
    child.on("close", (code) => resolve({ code, out }));
  }));
  const results = await Promise.all(runs);
  for (const r of results) assert.equal(r.code, 0, r.out);
  assert.ok(results.every((r) => !/rewritten/.test(r.out)), results.map((r) => r.out).join("\n"));
  assert.equal(git(copyOf(base, "busy"), "for-each-ref", "refs/heads/gifisi-diverged"), "");
});

test("work on a detached HEAD reaches the copy before it counts as backed up", (t) => {
  const { base, git, project, commit, backup } = setup(t);
  const dir = project("loose");
  commit(dir, "a.txt", "x");
  git(dir, "checkout", "-q", "--detach");
  const loose = commit(dir, "b.txt", "detached work");
  assert.equal(backup("run", dir).status, 0);
  assert.equal(git(copyOf(base, "loose"), "cat-file", "-t", loose), "commit");
});

test("a project kept on a server is not retried every turn, and a deleted folder does not fail the daily run", async (t) => {
  const { env, git, project, commit, backup } = setup(t);
  const hosted = project("hosted");
  commit(hosted, "a.txt", "x");
  git(hosted, "remote", "add", "origin", "git@github.com:someone/hosted.git");
  assert.equal(backup("run", hosted).status, 0);
  process.env.GIFISI_STATE_DIR = env.GIFISI_STATE_DIR;
  t.after(() => delete process.env.GIFISI_STATE_DIR);
  const { needsBackup } = await import("../backup.mjs");
  assert.equal(needsBackup(hosted), false, "the Stop hook would not start another run");

  const gone = project("gone");
  commit(gone, "a.txt", "x");
  assert.equal(backup("run", gone).status, 0);
  rmSync(gone, { recursive: true, force: true });
  const daily = backup("daily");
  assert.equal(daily.status, 0, daily.stdout);
  assert.match(daily.stdout, /folder is gone/);
});
