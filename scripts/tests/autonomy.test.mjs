// Tests for scripts/autonomy.mjs (grants given once, log of actions taken without asking) and
// for the gate line that asks the agent to summarize those actions.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const run = (script, args, env, input) => spawnSync(process.execPath, [path.join(ROOT, "scripts", script), ...args], {
  encoding: "utf8", input, env: { ...process.env, ...env },
});

function sandbox(t) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "gifisi-autonomy-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return { GIFISI_STATE_DIR: path.join(dir, "state"), GIFISI_UPDATE_CHECK: "0" };
}

test("a grant given once is read back, and an unknown grant is refused", async (t) => {
  const { grants, setGrant } = await import("../autonomy.mjs");
  const root = mkdtempSync(path.join(os.tmpdir(), "gifisi-grants-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  assert.deepEqual(grants(root), { publish: false });
  setGrant("publish", true, { root });
  assert.deepEqual(grants(root), { publish: true });
  setGrant("publish", false, { root });
  assert.deepEqual(grants(root), { publish: false });
  assert.throws(() => setGrant("delete-everything", true, { root }), /unknown grant/);
});

test("logged actions show up in the next gate as a summary to give, and disappear after ack", (t) => {
  const env = sandbox(t);
  assert.equal(run("autonomy.mjs", ["log", "Published the sales report fix (PR #3)", "revert PR #3 on GitHub"], env).status, 0);
  const prompt = JSON.stringify({ prompt: "adicionar exportação em CSV no relatório de vendas" });
  const first = run("harness-gate.mjs", [], env, prompt).stdout;
  assert.match(first, /Since the last summary you did these by yourself: Published the sales report fix \(PR #3\) \(undo: revert PR #3 on GitHub\)/);
  assert.match(first, /short friendly summary .* then run `node ".+autonomy\.mjs" ack`/);
  assert.equal(run("autonomy.mjs", ["ack"], env).status, 0);
  assert.doesNotMatch(run("harness-gate.mjs", [], env, prompt).stdout, /Since the last summary/);
});

test("log refuses an entry without a way to undo it", (t) => {
  const result = run("autonomy.mjs", ["log", "Pushed something"], sandbox(t));
  assert.equal(result.status, 1);
  assert.match(result.stderr, /how to undo/);
});
