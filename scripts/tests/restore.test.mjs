// Tests for scripts/restore.mjs: going back to a time or restore point adds history and never
// rewrites it, matches the old files exactly, follows the branch's own line, and can be undone.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

function repo(t) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "gifisi-restore-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const git = (args, date = "2026-11-01T12:00:00Z") => {
    const r = spawnSync("git", ["-C", dir, "-c", "user.name=Test", "-c", "user.email=test@example.com", "-c", "commit.gpgsign=false", "-c", "tag.gpgsign=false", ...args], {
      encoding: "utf8", env: { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date },
    });
    assert.equal(r.status, 0, `git ${args.join(" ")}: ${r.stderr}`);
    return r.stdout.trim();
  };
  git(["init", "-q", "-b", "main"]);
  const commit = (file, text, date) => {
    writeFileSync(path.join(dir, file), text);
    git(["add", "-A"], date);
    git(["commit", "-q", "-m", `${file} ${date}`], date);
    return git(["rev-parse", "HEAD"]);
  };
  return { dir, git, commit, tree: (ref) => git(["rev-parse", `${ref}^{tree}`]) };
}

const restore = (dir, ...args) => spawnSync(process.execPath, [path.join(ROOT, "scripts", "restore.mjs"), ...args, dir], {
  encoding: "utf8", env: { ...process.env, GIT_AUTHOR_NAME: "Test", GIT_AUTHOR_EMAIL: "test@example.com", GIT_COMMITTER_NAME: "Test", GIT_COMMITTER_EMAIL: "test@example.com" },
});

test("going back to a time matches the old files, keeps every commit, and the undo can be undone", (t) => {
  const { dir, git, commit, tree } = repo(t);
  const first = commit("report.txt", "v1", "2026-11-01T12:00:00Z");
  commit("report.txt", "v2", "2026-11-02T12:00:00Z");
  const third = commit("extra.txt", "new", "2026-11-03T12:00:00Z");

  const back = restore(dir, "to", "2026-11-01T18:00:00Z");
  assert.equal(back.status, 0, back.stdout + back.stderr);
  assert.equal(tree("HEAD"), tree(first), "files must equal the commit made before that time");
  assert.equal(readFileSync(path.join(dir, "report.txt"), "utf8"), "v1");
  assert.ok(!existsSync(path.join(dir, "extra.txt")), "a file added later is gone from the folder");
  assert.equal(git(["rev-list", "--count", "HEAD"]), "4", "the restore is a new commit on top, nothing removed");
  assert.equal(git(["merge-base", "--is-ancestor", third, "HEAD"]), "", "the newest old commit is still in the history");

  const undoTag = /undo with: restore\.mjs to (\S+)/.exec(back.stdout)?.[1];
  assert.ok(undoTag, `the output names how to undo: ${back.stdout}`);
  const again = restore(dir, "to", undoTag);
  assert.equal(again.status, 0, again.stdout + again.stderr);
  assert.equal(tree("HEAD"), tree(third), "undoing the undo brings back the newest files");
  assert.equal(git(["rev-list", "--count", "HEAD"]), "5");
});

test("a branch commit dated before the time but merged after it is never the target", (t) => {
  const { dir, git, commit, tree } = repo(t);
  commit("base.txt", "base", "2026-11-01T12:00:00Z");
  const mainline = commit("main.txt", "main work", "2026-11-02T12:00:00Z");
  git(["checkout", "-q", "-b", "side", "HEAD~1"]);
  commit("side.txt", "side work", "2026-11-03T12:00:00Z");
  git(["checkout", "-q", "main"]);
  git(["merge", "-q", "--no-ff", "-m", "merge side", "side"], "2026-11-05T12:00:00Z");

  const back = restore(dir, "to", "2026-11-04T12:00:00Z");
  assert.equal(back.status, 0, back.stdout + back.stderr);
  assert.equal(tree("HEAD"), tree(mainline), "main on Nov 4 had main.txt and not side.txt");
});

test("uncommitted work is never touched, and an unknown time is refused", (t) => {
  const { dir, commit } = repo(t);
  commit("a.txt", "one", "2026-11-01T12:00:00Z");
  commit("a.txt", "two", "2026-11-02T12:00:00Z");
  writeFileSync(path.join(dir, "a.txt"), "unsaved edit");
  const dirty = restore(dir, "to", "2026-11-01T18:00:00Z");
  assert.equal(dirty.status, 1);
  assert.match(dirty.stdout, /uncommitted changes/);
  assert.equal(readFileSync(path.join(dir, "a.txt"), "utf8"), "unsaved edit");

  writeFileSync(path.join(dir, "a.txt"), "two");
  const early = restore(dir, "to", "2020-01-01");
  assert.equal(early.status, 1);
  assert.match(early.stdout, /no commit on this branch before/);
});

test("an ignored local file the restore would bring back is never overwritten", (t) => {
  const { dir, git, commit } = repo(t);
  commit(".env", "OLD_KEY=1", "2026-11-01T12:00:00Z");
  git(["rm", "-q", "--cached", ".env"], "2026-11-02T12:00:00Z");
  commit(".gitignore", ".env\n", "2026-11-02T12:00:00Z");
  writeFileSync(path.join(dir, ".env"), "MY_REAL_KEY=abc");
  const back = restore(dir, "to", "2026-11-01T18:00:00Z");
  assert.equal(back.status, 1, back.stdout);
  assert.match(back.stdout, /not saved in git.*\.env/);
  assert.equal(readFileSync(path.join(dir, ".env"), "utf8"), "MY_REAL_KEY=abc");
});

test("a time git cannot read is refused instead of being taken as now", (t) => {
  const { dir, commit } = repo(t);
  commit("a.txt", "one", "2026-11-01T12:00:00Z");
  for (const when of ["ontem", "banana", "2 dias atrás"]) {
    const r = restore(dir, "to", when);
    assert.equal(r.status, 1, `${when}: ${r.stdout}`);
    assert.match(r.stdout, /not a restore point or a time/);
  }
});

test("a restore point outside the branch's own history is refused, and a fresh branch from main accepts it", (t) => {
  const { dir, git, commit, tree } = repo(t);
  commit("a.txt", "one", "2026-11-01T12:00:00Z");
  git(["checkout", "-q", "-b", "feat"]);
  commit("b.txt", "feature", "2026-11-02T12:00:00Z");
  git(["checkout", "-q", "main"]);
  const pointed = commit("a.txt", "two", "2026-11-03T12:00:00Z");
  assert.equal(restore(dir, "point", "before PR 9").status, 0);
  commit("a.txt", "three", "2026-11-04T12:00:00Z");
  const tag = git(["tag", "-l", "gifisi-restore/*"]);

  git(["checkout", "-q", "feat"]);
  const refused = restore(dir, "to", tag);
  assert.equal(refused.status, 1, refused.stdout);
  assert.match(refused.stdout, /not in the history of feat; switch to main first/);
  assert.ok(existsSync(path.join(dir, "b.txt")), "the feature branch is untouched");

  git(["checkout", "-q", "-b", "undo-pr-9", "main"]);
  const undone = restore(dir, "to", tag);
  assert.equal(undone.status, 0, undone.stdout);
  assert.equal(tree("HEAD"), tree(pointed), "the usual way to undo a publish works");
});

test("a bare date means the end of that day, not the current time of day", (t) => {
  const { dir, commit, tree } = repo(t);
  commit("a.txt", "morning", "2026-11-30T08:00:00Z");
  const evening = commit("a.txt", "evening", "2026-11-30T22:00:00Z");
  commit("a.txt", "next day", "2026-12-01T09:00:00Z");
  const r = restore(dir, "to", "2026-11-30");
  assert.equal(r.status, 0, r.stdout);
  assert.equal(tree("HEAD"), tree(evening));
});

test("restore points are listed newest first with their label", (t) => {
  const { dir, commit } = repo(t);
  commit("a.txt", "one", "2026-11-01T12:00:00Z");
  assert.equal(restore(dir, "point", "before PR 7").status, 0);
  const list = restore(dir, "list");
  assert.match(list.stdout, /gifisi-restore\/\S+-before-pr-7\s+before PR 7/);
});
