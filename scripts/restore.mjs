#!/usr/bin/env node
// Restore points and safe undo for a project's git history.
//   node restore.mjs point <label> [project]   tag the current commit as a restore point
//   node restore.mjs list [project]            print the restore points, newest first
//   node restore.mjs to <when|tag> [project]   make the files match that time or restore point
// "to" never resets or force-pushes. It tags the current commit (so the undo can be undone), finds
// the target on the branch's own line (`git rev-list -1 --first-parent --before=<when>`, so a
// feature-branch commit dated before the time but merged after it is never picked), and adds one
// new commit whose files equal the target's. Every later commit stays in the history.
// <when> is anything git reads as a date: "yesterday", "3 days ago", "2026-11-30 18:00".
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { isMain } from "./lib/paths.mjs";

export const TAG_PREFIX = "gifisi-restore/";

export const runGit = (cwd, args) => {
  const r = spawnSync("git", ["-C", cwd, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  return { status: r.status ?? 1, out: (r.stdout ?? "").trim(), err: (r.stderr ?? "").trim() };
};

const stamp = (now) => now.toISOString().replace(/\.\d{3}Z$/, "Z").replace(/:/g, "-");
const slug = (label) => String(label).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "point";

// Times git reads reliably. Anything else (git would silently read "ontem" or "banana" as now) is
// refused, so the agent translates the user's words into one of these first.
const TIME = /^(now|today|yesterday|\d+[ .](second|minute|hour|day|week|month|year)s?[ .]ago|\d{4}-\d{2}-\d{2}([ T]\d{2}:\d{2}(:\d{2})?)?(Z|[+-]\d{2}:?\d{2})?)$/i;

const currentBranch = (dir, git) => {
  const r = git(dir, ["symbolic-ref", "--quiet", "--short", "HEAD"]);
  return r.status === 0 && r.out ? r.out : null;
};

// A restore point remembers the branch it belongs to, so it is never applied to another one.
export function tagRestorePoint(project, label, { ref = "HEAD", branch = currentBranch(project, runGit), now = new Date(), git = runGit } = {}) {
  const tag = `${TAG_PREFIX}${stamp(now)}-${slug(label)}`;
  const message = `Restore point: ${label}${branch ? `\n\nbranch: ${branch}` : ""}`;
  const r = git(project, ["tag", "-a", tag, "-m", message, ref]);
  return r.status === 0 ? { ok: true, tag } : { ok: false, message: `could not tag ${ref}: ${r.err || r.out}` };
}

export function listRestorePoints(project, { git = runGit } = {}) {
  const r = git(project, ["tag", "-l", `${TAG_PREFIX}*`, "--sort=-creatordate", "--format=%(refname:short)\t%(creatordate:iso-strict)\t%(contents:subject)"]);
  if (r.status !== 0 || !r.out) return [];
  return r.out.split("\n").map((line) => {
    const [tag, at, subject] = line.split("\t");
    return { tag, at, label: subject.replace(/^Restore point: /, "") };
  });
}

// The commit to go back to: a restore point tag, or the last commit on this branch's own line
// made before <when>.
export function resolveTarget(project, when, { git = runGit } = {}) {
  const tag = git(project, ["rev-parse", "--verify", "--quiet", `refs/tags/${when}^{commit}`]);
  if (tag.status === 0 && tag.out) {
    const body = git(project, ["tag", "-l", when, "--format=%(contents:body)"]).out;
    return { ok: true, commit: tag.out, how: `restore point ${when}`, branch: /^branch: (.+)$/m.exec(body)?.[1]?.trim() ?? null };
  }
  if (!TIME.test(String(when).trim())) {
    return { ok: false, message: `"${when}" is not a restore point or a time git reads reliably; use a date like "2026-11-30 18:00" or "3 days ago"` };
  }
  // git reads a bare date as that date at the current time of day; "how it was on the 30th"
  // means the end of that day.
  const time = /^\d{4}-\d{2}-\d{2}$/.test(String(when).trim()) ? `${String(when).trim()} 23:59:59` : when;
  const found = git(project, ["rev-list", "-1", "--first-parent", `--before=${time}`, "HEAD"]);
  if (found.status !== 0) return { ok: false, message: `git could not read "${when}" as a time` };
  if (!found.out) return { ok: false, message: `no commit on this branch before "${when}"` };
  return { ok: true, commit: found.out, how: `the last commit before ${when}`, branch: null };
}

export function restoreTo(project, when, { now = new Date(), git = runGit } = {}) {
  const dir = path.resolve(project);
  if (git(dir, ["rev-parse", "--verify", "--quiet", "HEAD"]).status !== 0) return { ok: false, message: `${dir} has no commits to go back to` };
  const dirty = git(dir, ["status", "--porcelain"]);
  if (dirty.out) return { ok: false, message: "there are uncommitted changes; commit them first so nothing is lost" };
  const branch = currentBranch(dir, git);
  if (!branch) return { ok: false, message: "not on a branch; switch to the branch to restore first" };
  const target = resolveTarget(dir, when, { git });
  if (!target.ok) return target;
  const line = git(dir, ["rev-list", "--first-parent", "HEAD"]).out.split("\n");
  if (!line.includes(target.commit)) {
    return { ok: false, message: `${when} is not in the history of ${branch}; switch to ${target.branch ?? "the branch it was made on"} first` };
  }
  const head = git(dir, ["rev-parse", "HEAD"]).out;
  const tree = git(dir, ["rev-parse", `${target.commit}^{tree}`]).out;
  if (git(dir, ["rev-parse", "HEAD^{tree}"]).out === tree) return { ok: true, changed: false, message: `already matches ${target.how}` };
  // A file the restore brings back may exist here untracked or ignored (a local .env): git would
  // overwrite it without asking, so refuse and name it.
  const added = git(dir, ["diff", "--name-only", "--no-renames", "--diff-filter=A", "HEAD", target.commit]).out.split("\n").filter(Boolean);
  const inTheWay = added.filter((file) => existsSync(path.join(dir, file)));
  if (inTheWay.length) {
    return { ok: false, message: `these files exist here but are not saved in git, and the restore would overwrite them: ${inTheWay.join(", ")}; move them somewhere safe first` };
  }
  const before = tagRestorePoint(dir, `before restore to ${when}`, { branch, now, git });
  if (!before.ok) return before;
  const short = target.commit.slice(0, 7);
  const commit = git(dir, ["commit-tree", tree, "-p", head, "-m", `Restore files to ${target.how} (${short})\n\nUndo with: restore.mjs to ${before.tag}`]);
  if (commit.status !== 0) return { ok: false, message: `could not build the restore commit: ${commit.err}` };
  const move = git(dir, ["merge", "--ff-only", "--quiet", commit.out]);
  if (move.status !== 0) return { ok: false, message: `could not apply the restore commit: ${move.err}` };
  return { ok: true, changed: true, commit: commit.out, undo: before.tag, message: `files now match ${target.how} (${short}); undo with: restore.mjs to ${before.tag}` };
}

function main(argv = process.argv.slice(2)) {
  const [command, arg, project = process.cwd()] = argv;
  if (command === "point" && arg) {
    const r = tagRestorePoint(project, arg);
    console.log(r.ok ? `restore: point ${r.tag}` : `restore: ${r.message}`);
    return r.ok ? 0 : 1;
  }
  if (command === "list") {
    const points = listRestorePoints(arg ?? process.cwd());
    console.log(points.length ? points.map((p) => `${p.at}  ${p.tag}  ${p.label}`).join("\n") : "restore: no restore points yet");
    return 0;
  }
  if (command === "to" && arg) {
    const r = restoreTo(project, arg);
    console.log(`restore: ${r.message}`);
    return r.ok ? 0 : 1;
  }
  console.error('usage: node restore.mjs point <label> [project] | list [project] | to <when|tag> [project]');
  return 1;
}

if (isMain(import.meta.url)) process.exitCode = main();
