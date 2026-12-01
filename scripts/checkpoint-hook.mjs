#!/usr/bin/env node
// Claude Code Stop hook: the checkpoint rule as structure. The router asks the agent to commit
// verified work without being asked, but Claude Code's own default ("commit only when asked")
// wins over text. When a turn ends in a project folder whose files are not committed, or that
// has files and no repository, this hook hands the turn back once with the rule, so the agent
// commits or says in one line why the work is not verified yet. It never commits by itself.
// When the tree is clean and has commits its backup copy lacks, it starts backup.mjs in the
// background (GIFISI_BACKUP=0 turns that off).
//
// Silent for the home folder, the harness itself, empty folders, a clean tree, the second stop
// in a row (stop_hook_active), a state it already flagged in this session, GIFISI_CHECKPOINT=0,
// and on any error.
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { needsBackup } from "./backup.mjs";
import { HARNESS_ROOT, isMain, stateDir } from "./lib/paths.mjs";

const KEEP = 100;

function gitStatus(dir) {
  const result = spawnSync("git", ["-C", dir, "status", "--porcelain"], { encoding: "utf8" });
  return result.status === 0 ? result.stdout.trim() : null;
}

const hasProjectFiles = (dir) => readdirSync(dir).some((name) => !name.startsWith("."));

// The reason to hand back, or null to let the turn end.
export function checkpointReason(dir) {
  const resolved = path.resolve(dir);
  const harness = path.resolve(HARNESS_ROOT);
  if (resolved === path.resolve(os.homedir()) || resolved === harness || harness.startsWith(resolved + path.sep)) return null;
  if (!existsSync(path.join(resolved, ".git"))) {
    if (!hasProjectFiles(resolved)) return null;
    return "[gifisi-harness checkpoint] This project folder has files and no git repository. Per the router's checkpoint rule, the user does not have to ask: if this task's work is verified, run `git init`, add a `.gitignore` for dependencies, builds and secrets, commit the project files with a clear message, and say so in one line. If it is not verified yet, say that in one line instead.";
  }
  const status = gitStatus(resolved);
  if (!status) return null;
  const count = status.split("\n").length;
  return `[gifisi-harness checkpoint] ${count} file(s) are changed and not committed. Per the router's checkpoint rule, the user does not have to ask: if this task's Done Predicate holds, commit the files you changed in this task locally with a clear message (never .env*, keys or build output) and say so in one line. If the work is not verified yet, say that in one line instead. Do not push.`;
}

function seen(sessionId, fingerprint) {
  const file = path.join(stateDir(), "checkpoint.json");
  let entries = [];
  try {
    entries = JSON.parse(readFileSync(file, "utf8")).entries ?? [];
  } catch {
    entries = [];
  }
  const key = `${sessionId}:${fingerprint}`;
  if (entries.includes(key)) return true;
  mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify({ entries: [...entries, key].slice(-KEEP) }));
  renameSync(tmp, file);
  return false;
}

// A committed project gets its backup copy right away. The push runs detached so a large first
// copy or a busy OneDrive never holds the turn past the hook's timeout.
function startBackup(dir) {
  const resolved = path.resolve(dir);
  if (resolved === path.resolve(os.homedir()) || !existsSync(path.join(resolved, ".git")) || !needsBackup(resolved)) return false;
  const child = spawn(process.execPath, [path.join(HARNESS_ROOT, "scripts", "backup.mjs"), "run", resolved], {
    detached: true, stdio: "ignore", windowsHide: true,
  });
  child.unref();
  return true;
}

export function handle(event) {
  if (event.stop_hook_active) return null;
  const dir = typeof event.cwd === "string" && event.cwd ? event.cwd : process.cwd();
  const reason = checkpointReason(dir);
  if (!reason) {
    if (process.env.GIFISI_BACKUP !== "0") startBackup(dir);
    return null;
  }
  const fingerprint = createHash("sha256").update(`${path.resolve(dir)}\n${gitStatus(dir) ?? "no-git"}`).digest("hex").slice(0, 16);
  if (seen(String(event.session_id ?? "no-session"), fingerprint)) return null;
  return JSON.stringify({ decision: "block", reason });
}

function main() {
  try {
    if (process.env.GIFISI_CHECKPOINT === "0") return;
    const event = JSON.parse(readFileSync(0, "utf8"));
    if (event === null || typeof event !== "object" || Array.isArray(event)) return;
    const out = handle(event);
    if (out) process.stdout.write(`${out}\n`);
  } catch {
    // Fail open: the turn ends normally.
  }
}

if (isMain(import.meta.url)) main();
