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
import path from "node:path";
import { isMain } from "./lib/paths.mjs";

export const TAG_PREFIX = "gifisi-restore/";

export const runGit = (cwd, args) => {
  const r = spawnSync("git", ["-C", cwd, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  return { status: r.status ?? 1, out: (r.stdout ?? "").trim(), err: (r.stderr ?? "").trim() };
};

const stamp = (now) => now.toISOString().replace(/\.\d{3}Z$/, "Z").replace(/:/g, "-");
const slug = (label) => String(label).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "point";

export function tagRestorePoint(project, label, { ref = "HEAD", now = new Date(), git = runGit } = {}) {
  const tag = `${TAG_PREFIX}${stamp(now)}-${slug(label)}`;
  const r = git(project, ["tag", "-a", tag, "-m", `Restore point: ${label}`, ref]);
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
  if (tag.status === 0 && tag.out) return { ok: true, commit: tag.out, how: `restore point ${when}` };
  const found = git(project, ["rev-list", "-1", "--first-parent", `--before=${when}`, "HEAD"]);
  if (found.status !== 0) return { ok: false, message: `git could not read "${when}" as a time or restore point` };
  if (!found.out) return { ok: false, message: `no commit on this branch before "${when}"` };
  return { ok: true, commit: found.out, how: `the last commit before ${when}` };
}

export function restoreTo(project, when, { now = new Date(), git = runGit } = {}) {
  const dir = path.resolve(project);
  const dirty = git(dir, ["status", "--porcelain"]);
  if (dirty.status !== 0) return { ok: false, message: `${dir} is not a git repository` };
  if (dirty.out) return { ok: false, message: "there are uncommitted changes; commit them first so nothing is lost" };
  const target = resolveTarget(dir, when, { git });
  if (!target.ok) return target;
  const head = git(dir, ["rev-parse", "HEAD"]).out;
  const tree = git(dir, ["rev-parse", `${target.commit}^{tree}`]).out;
  if (git(dir, ["rev-parse", "HEAD^{tree}"]).out === tree) return { ok: true, changed: false, message: `already matches ${target.how}` };
  const before = tagRestorePoint(dir, `before restore to ${when}`, { now, git });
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
