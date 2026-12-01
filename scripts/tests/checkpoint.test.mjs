// Tests for scripts/checkpoint-hook.mjs, the Stop hook that turns the checkpoint rule into structure.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const HOOK = path.join(ROOT, "scripts", "checkpoint-hook.mjs");

function setup(t) {
  const base = mkdtempSync(path.join(os.tmpdir(), "gifisi-checkpoint-"));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const project = path.join(base, "project");
  mkdirSync(project);
  const state = path.join(base, "state");
  const stop = (extra = {}) => {
    const r = spawnSync(process.execPath, [HOOK], {
      input: JSON.stringify({ hook_event_name: "Stop", session_id: "s1", cwd: project, stop_hook_active: false, ...extra }),
      encoding: "utf8", env: { ...process.env, GIFISI_STATE_DIR: state, GIFISI_BACKUP_DIR: path.join(base, "backups") },
    });
    assert.equal(r.status, 0);
    return r.stdout.trim() ? JSON.parse(r.stdout) : null;
  };
  const git = (...args) => spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.invalid", "-C", project, ...args], { encoding: "utf8" });
  return { project, stop, git };
}

test("a folder with files and no repository gets the turn back once, asking for git init and a commit", (t) => {
  const { project, stop } = setup(t);
  writeFileSync(path.join(project, "relatorio.py"), "print('ok')\n");
  const first = stop();
  assert.equal(first.decision, "block");
  assert.match(first.reason, /no git repository.*run `git init`.*commit/s);
  assert.equal(stop(), null, "the same state is flagged once per session");
});

test("uncommitted changes in a repository get one reminder; a clean tree and a second stop do not", (t) => {
  const { project, stop, git } = setup(t);
  git("init", "-q");
  writeFileSync(path.join(project, "a.txt"), "one\n");
  const dirty = stop();
  assert.match(dirty.reason, /1 file\(s\) are changed and not committed.*Do not push/s);
  writeFileSync(path.join(project, "b.txt"), "two\n");
  assert.equal(stop({ stop_hook_active: true }), null, "never loops on its own block");
  git("add", "-A");
  git("commit", "-qm", "work");
  assert.equal(stop(), null, "clean tree");
});

test("empty folders, the home folder and GIFISI_CHECKPOINT=0 stay silent", (t) => {
  const { stop } = setup(t);
  assert.equal(stop(), null, "empty project folder");
  assert.equal(stop({ cwd: os.homedir(), session_id: "home" }), null, "home folder");
  const r = spawnSync(process.execPath, [HOOK], { input: "{}", encoding: "utf8", env: { ...process.env, GIFISI_CHECKPOINT: "0" } });
  assert.equal(r.stdout, "");
});
