#!/usr/bin/env node
// A copy of every local project's history off this folder, with no setup by the user.
//   node backup.mjs run [project]        push the project's branches and tags to its backup copy
//   node backup.mjs daily                tag a daily restore point and back up every known project
//   node backup.mjs restore <project> [into]   rebuild a lost project folder from its backup copy
//   node backup.mjs enable | disable | status   the daily task (same scheduler as auto-update)
// The copy is a bare git repository in OneDrive when this machine has it (so it also leaves the
// machine), else in ~/gifisi-backups. Each project folder gets its own copy, named after the folder
// plus a hash of its full path, so two folders called "relatorio" never share one. A project whose
// remote is a server (GitHub, GitLab, ssh) already has an off-machine copy and is skipped.
// Pushes never force: a branch whose history was rewritten goes to a side branch instead.
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { isScheduled, scheduleDaily, unscheduleDaily } from "./auto-update.mjs";
import { HARNESS_ROOT, isMain, stateDir } from "./lib/paths.mjs";
import { runGit, tagRestorePoint, TAG_PREFIX } from "./restore.mjs";

export const BACKUP_TASK = process.env.GIFISI_BACKUP_TASK_NAME || "gifisi-harness-backup";
export const REMOTE = "gifisi-backup";
const SERVER_URL = /^(https?:\/\/|ssh:\/\/|git:\/\/|[\w.-]+@[\w.-]+:)/;

const key = (dir) => (process.platform === "win32" ? path.resolve(dir).toLowerCase() : path.resolve(dir));
const registryFile = () => path.join(stateDir(), "backups.json");

export function backupHome(env = process.env) {
  if (env.GIFISI_BACKUP_DIR) return path.resolve(env.GIFISI_BACKUP_DIR);
  const cloud = [env.OneDrive, env.OneDriveConsumer, env.OneDriveCommercial].find((dir) => dir && existsSync(dir));
  return path.join(cloud ?? os.homedir(), "gifisi-backups");
}

export function backupPath(project, env = process.env) {
  const name = path.basename(path.resolve(project)).toLowerCase().replace(/[^a-z0-9._-]+/g, "-") || "project";
  const hash = createHash("sha256").update(key(project)).digest("hex").slice(0, 8);
  return path.join(backupHome(env), `${name}-${hash}.git`);
}

export function readRegistry() {
  try {
    const value = JSON.parse(readFileSync(registryFile(), "utf8"));
    return value && typeof value.projects === "object" ? value : { projects: {} };
  } catch {
    return { projects: {} };
  }
}

function record(project, entry) {
  const registry = readRegistry();
  registry.projects[key(project)] = { path: path.resolve(project), ...entry };
  mkdirSync(path.dirname(registryFile()), { recursive: true });
  const tmp = `${registryFile()}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(registry, null, 2)}\n`);
  renameSync(tmp, registryFile());
}

// The remote that already keeps this project off the machine, if any.
export function serverRemote(project, git = runGit) {
  const lines = git(project, ["remote", "-v"]).out.split("\n").filter(Boolean);
  const hit = lines.map((l) => l.split(/\s+/)).find(([name, url]) => name !== REMOTE && SERVER_URL.test(url ?? ""));
  return hit?.[0] ?? null;
}

const head = (project, git) => {
  const r = git(project, ["rev-parse", "--verify", "--quiet", "HEAD"]);
  return r.status === 0 ? r.out : null;
};

// True when the project has commits that its backup copy has not received yet.
export function needsBackup(project, git = runGit) {
  const current = head(project, git);
  return Boolean(current) && readRegistry().projects[key(project)]?.head !== current;
}

export function backup(project, { env = process.env, now = new Date(), git = runGit } = {}) {
  const dir = path.resolve(project);
  const current = head(dir, git);
  if (!current) return { ok: true, skipped: "no commits yet" };
  const server = serverRemote(dir, git);
  if (server) {
    record(dir, { head: current, at: now.toISOString(), skipped: "server remote" });
    return { ok: true, skipped: `already copied off this machine by remote ${server}` };
  }
  const target = backupPath(dir, env);
  const lock = acquire(target, now);
  if (!lock) return { ok: true, skipped: "another backup of this project is running; the next turn or the daily run catches up" };
  try {
    return pushTo(dir, target, current, { now, git });
  } finally {
    rmSync(lock, { recursive: true, force: true });
  }
}

// One backup per copy at a time: mkdir is atomic, so a second run sees the lock and leaves the
// work to the next one instead of racing on `init --bare` and on the same refs. A lock older
// than ten minutes is a crashed run and is taken over.
function acquire(target, now) {
  const lock = `${target}.lock`;
  mkdirSync(path.dirname(target), { recursive: true });
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      mkdirSync(lock);
      return lock;
    } catch {
      let age = 0;
      try {
        age = now.getTime() - statSync(lock).mtimeMs;
      } catch {
        continue;
      }
      if (age < 10 * 60 * 1000) return null;
      rmSync(lock, { recursive: true, force: true });
    }
  }
  return null;
}

// Pushes by path, never through a configured remote, so the project's own remotes stay as the
// user left them and worktrees sharing one config never point at each other's copy.
function pushTo(dir, target, current, { now, git }) {
  if (!existsSync(path.join(target, "HEAD"))) {
    const init = git(path.dirname(target), ["init", "--bare", "--quiet", target]);
    if (init.status !== 0) return { ok: false, message: `could not create the backup copy at ${target}: ${init.err}` };
  }
  const branch = git(dir, ["symbolic-ref", "--quiet", "HEAD"]).out;
  // Work on a detached HEAD belongs to no branch, so it gets its own ref in the copy.
  const detached = branch ? [] : [`${current}:refs/heads/gifisi-detached/${current.slice(0, 12)}`];
  const push = git(dir, ["push", "--porcelain", target, "refs/heads/*:refs/heads/*", "refs/tags/*:refs/tags/*", ...detached]);
  const refused = `${push.out}\n${push.err}`.split("\n").filter((l) => l.startsWith("!"));
  // Only a non-fast-forward means the history was rewritten; any other refusal is a transient
  // failure and the commits are not recorded as copied.
  const rejected = refused.filter((l) => /\[rejected\] \((non-fast-forward|fetch first)\)/.test(l))
    .map((l) => /^!\s+refs\/heads\/(\S+):refs\/heads\/\S+\s/.exec(l)?.[1]).filter(Boolean);
  const transient = refused.filter((l) => !/refs\/tags\//.test(l) && !rejected.some((b) => l.includes(`refs/heads/${b}:`)));
  if ((push.status !== 0 && !refused.length) || transient.length) {
    return { ok: false, message: `push to ${target} failed: ${(transient[0] ?? push.err.split("\n").at(-1)).trim()}` };
  }
  const stamp = now.toISOString().replace(/\.\d{3}Z$/, "Z").replace(/:/g, "-");
  for (const name of rejected) {
    git(dir, ["push", "--quiet", target, `refs/heads/${name}:refs/heads/gifisi-diverged/${stamp}/${name}`]);
  }
  // The copy's HEAD follows the project's branch, so a restore checks out the right one.
  if (branch.startsWith("refs/heads/") && !rejected.includes(branch.slice(11))) git(target, ["symbolic-ref", "HEAD", branch]);
  record(dir, { head: current, at: now.toISOString(), target });
  const kept = rejected.length ? `; rewritten branches kept beside the old ones: ${rejected.join(", ")}` : "";
  return { ok: true, target, message: `copied to ${target}${kept}` };
}

// The daily catch-up: a restore point for every project that changed, then its copy.
export function daily({ env = process.env, now = new Date(), git = runGit } = {}) {
  const results = [];
  for (const entry of Object.values(readRegistry().projects)) {
    if (!existsSync(path.join(entry.path, ".git"))) {
      results.push({ project: entry.path, ok: true, skipped: "folder is gone; its copy stays, and backup.mjs restore rebuilds it" });
      continue;
    }
    const current = head(entry.path, git);
    const tagged = git(entry.path, ["tag", "--points-at", "HEAD", "-l", `${TAG_PREFIX}*`]).out;
    if (current && !tagged) tagRestorePoint(entry.path, "daily", { now, git });
    results.push({ project: entry.path, ...backup(entry.path, { env, now, git }) });
  }
  return results;
}

export function restoreFrom(project, into = project, { env = process.env, git = runGit } = {}) {
  const source = readRegistry().projects[key(project)]?.target ?? backupPath(project, env);
  if (!existsSync(path.join(source, "HEAD"))) return { ok: false, message: `no backup copy for ${project} at ${source}` };
  if (existsSync(into)) return { ok: false, message: `${into} already exists; restore into a new folder` };
  const clone = git(path.dirname(path.resolve(into)), ["clone", "--quiet", "--origin", REMOTE, source, path.resolve(into)]);
  return clone.status === 0 ? { ok: true, message: `restored ${into} from ${source}` } : { ok: false, message: `clone failed: ${clone.err}` };
}

function main(argv = process.argv.slice(2)) {
  const [command, arg, extra] = argv;
  const script = path.join(HARNESS_ROOT, "scripts", "backup.mjs");
  if (command === "run") {
    const r = backup(arg ?? process.cwd());
    console.log(`backup: ${r.skipped ?? r.message}`);
    return r.ok ? 0 : 1;
  }
  if (command === "daily") {
    const results = daily();
    for (const r of results) console.log(`backup: ${r.project}: ${r.skipped ?? r.message}`);
    return results.every((r) => r.ok) ? 0 : 1;
  }
  if (command === "restore" && arg) {
    const r = restoreFrom(arg, extra ?? arg);
    console.log(`backup: ${r.message}`);
    return r.ok ? 0 : 1;
  }
  if (command === "enable" || command === "disable") {
    const r = command === "enable" ? scheduleDaily({ name: BACKUP_TASK, script, args: ["daily"], time: "13:00" }) : unscheduleDaily({ name: BACKUP_TASK });
    console.log(`backup: ${command} ${r.status === 0 ? "done" : `failed: ${r.out}`}`);
    return r.status === 0 ? 0 : 1;
  }
  if (command === "status") {
    console.log(JSON.stringify({ home: backupHome(), dailyTask: isScheduled({ name: BACKUP_TASK }), projects: Object.values(readRegistry().projects) }, null, 2));
    return 0;
  }
  console.error("usage: node backup.mjs run [project] | daily | restore <project> [into] | enable | disable | status");
  return 1;
}

if (isMain(import.meta.url)) process.exitCode = main();
