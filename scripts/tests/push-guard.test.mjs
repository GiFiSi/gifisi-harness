// The push guard: a PreToolUse hook that refuses a command which would send commits carrying a
// personal or infrastructure detail, scanning every commit in remote..local, not only the last.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { spawnSync } from "../lib/proc.mjs";
import { sendingCommands } from "../push-guard.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const HOOK = path.join(ROOT, "scripts", "push-guard.mjs");

function sandbox(t) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "gifisi-push-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const remote = path.join(dir, "remote.git");
  const work = path.join(dir, "work");
  const run = (cwd, ...args) => spawnSync("git", args, { cwd, encoding: "utf8" });
  mkdirSync(remote);
  run(remote, "init", "-q", "--bare");
  mkdirSync(work);
  run(work, "init", "-q", "-b", "main");
  run(work, "config", "user.email", "t@example.com");
  run(work, "config", "user.name", "t");
  run(work, "remote", "add", "origin", remote);
  const commit = (name, text, message) => {
    if (text === null) run(work, "rm", "-q", name);
    else { writeFileSync(path.join(work, name), text); run(work, "add", name); }
    run(work, "commit", "-q", "-m", message);
  };
  commit("README.md", "hello\n", "base");
  run(work, "push", "-q", "origin", "main");
  return { work, run, commit };
}

const hook = (work, command) => spawnSync(process.execPath, [HOOK], { input: JSON.stringify({ tool_name: "Bash", tool_input: { command }, cwd: work }), encoding: "utf8" });

test("a push whose middle commit leaks a user folder is refused before it leaves, a clean push passes", (t) => {
  const { work, run, commit } = sandbox(t);
  run(work, "switch", "-q", "-c", "feature");
  commit("notes.md", "built in C:/Users/fulano/projetos\n", "add notes");
  commit("notes.md", null, "remove notes");
  const refused = hook(work, "git push origin feature");
  assert.equal(refused.status, 2, "a leak in the middle commit must block the push");
  assert.match(refused.stderr, /push guard\] Not sent/);
  assert.match(refused.stderr, /notes\.md: user folder "C:\/Users\/fulano"/);
  assert.match(refused.stderr, /commit [0-9a-f]{7}/);
  assert.equal(run(work, "ls-remote", "origin", "refs/heads/feature").stdout, "", "nothing was sent");

  run(work, "switch", "-q", "main");
  commit("guide.md", "see <user-home> and user@example.com\n", "clean change");
  const clean = hook(work, "git push origin main");
  assert.equal(clean.status, 0, clean.stderr);
  assert.equal(clean.stderr, "");
});

test("commands that send commits are recognised and others are left alone", () => {
  const kinds = (command) => sendingCommands(command, "/w").map((s) => s.kind);
  assert.deepEqual(kinds("git push origin main"), ["push"]);
  assert.deepEqual(kinds("git -C /repo push --force"), ["push"]);
  assert.deepEqual(kinds("cd /repo && git status && git push"), ["push"]);
  assert.deepEqual(kinds("gh pr create --title x"), ["gh"]);
  assert.deepEqual(kinds("gh repo sync"), ["gh"]);
  assert.deepEqual(kinds("git status; git log -3; echo git push"), []);
  assert.deepEqual(kinds("node autonomy.mjs publish 12"), []);
});

test("redirections and Git Bash paths do not confuse the guard", (t) => {
  const { work, run, commit } = sandbox(t);
  run(work, "switch", "-q", "-c", "feature");
  commit("a.txt", "fine\n", "fine change");
  assert.equal(hook(work, "git push origin feature 2>&1 | tail -2").status, 0, "2>&1 is not a refspec");
  assert.equal(hook(work, "git push origin feature > out.txt 2>/dev/null").status, 0, "> file is not a refspec");
  if (process.platform === "win32") {
    const drive = work.replace(/^([A-Za-z]):/, (_, d) => `/${d.toLowerCase()}`).replace(/\\/g, "/");
    assert.equal(hook(os.tmpdir(), `git -C ${drive} push origin feature`).status, 0, "/c/... resolves to the repository");
  }
  commit("b.txt", "reach me at 10.9.8.7\n", "leak");
  assert.equal(hook(work, "git push origin feature 2>&1").status, 2, "a leak is still caught with a redirection");
});

test("every ref being sent is checked: --all, an explicit refspec, and gh pr create", (t) => {
  const { work, run, commit } = sandbox(t);
  run(work, "switch", "-q", "-c", "side");
  commit("a.txt", "10.20.30.40 is the box\n", "side change");
  run(work, "switch", "-q", "main");
  assert.equal(hook(work, "git push origin main").status, 0, "main alone is clean");
  assert.equal(hook(work, "git push --all origin").status, 2, "--all includes the side branch");
  assert.equal(hook(work, "git push origin side:side").status, 2, "an explicit refspec is read");
  run(work, "switch", "-q", "side");
  assert.equal(hook(work, "gh pr create --fill").status, 2, "gh pr create sends the current branch");
  assert.equal(hook(work, "git push origin --delete side").status, 0, "a delete sends no commits");
});

test("an unreadable repository blocks a send instead of letting it through", (t) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "gifisi-push-none-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const out = hook(dir, "git push origin main");
  assert.equal(out.status, 2);
  assert.match(out.stderr, /could not verify/);
  assert.equal(hook(dir, "ls -la").status, 0, "other commands pass untouched");
});
