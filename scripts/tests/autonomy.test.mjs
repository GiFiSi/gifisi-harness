// Tests for scripts/autonomy.mjs (grants given once, log of actions taken without asking) and
// for the gate line that asks the agent to summarize those actions.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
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
  assert.match(first, /short friendly summary .* then run `node ".+autonomy\.mjs" ack ".+"`/);
  assert.equal(run("autonomy.mjs", ["ack"], env).status, 0);
  assert.doesNotMatch(run("harness-gate.mjs", [], env, prompt).stdout, /Since the last summary/);
});

test("log refuses an entry without a way to undo it", (t) => {
  const result = run("autonomy.mjs", ["log", "Pushed something"], sandbox(t));
  assert.equal(result.status, 1);
  assert.match(result.stderr, /how to undo/);
});

test("an action is reported only in the project where it happened, and ack clears only that project", (t) => {
  const env = sandbox(t);
  const base = mkdtempSync(path.join(os.tmpdir(), "gifisi-projects-"));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const harness = path.join(base, "harness");
  const report = path.join(base, "company-report");
  mkdirSync(harness);
  mkdirSync(report);
  assert.equal(run("autonomy.mjs", ["log", "Merged PR #11", "revert the merge of PR #11", harness], env).status, 0);
  const ask = (cwd) => run("harness-gate.mjs", [], env, JSON.stringify({ prompt: "como está o relatório automático da empresa hoje", cwd })).stdout;
  assert.doesNotMatch(ask(report), /Since the last summary/, "another project must not report this action");
  assert.match(ask(harness), /Since the last summary you did these by yourself: Merged PR #11/);
  assert.ok(ask(harness).includes(`autonomy.mjs" ack "${harness.split(path.sep).join("/")}"`), "the ack names this project");
  assert.equal(run("autonomy.mjs", ["ack", report], env).status, 0);
  assert.match(ask(harness), /Merged PR #11/, "acknowledging another project leaves this one pending");
  assert.equal(run("autonomy.mjs", ["ack", harness], env).status, 0);
  assert.doesNotMatch(ask(harness), /Since the last summary/);
});

test("publish merges only with the grant and after every check passes, never with zero checks", async (t) => {
  const env = sandbox(t);
  process.env.GIFISI_STATE_DIR = env.GIFISI_STATE_DIR;
  t.after(() => delete process.env.GIFISI_STATE_DIR);
  const { publish, setGrant } = await import("../autonomy.mjs");
  const root = mkdtempSync(path.join(os.tmpdir(), "gifisi-publish-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const github = (checks, watchStatus = 0) => {
    const calls = [];
    const gh = (args) => {
      calls.push(args.join(" "));
      if (args.includes("--json")) return { status: 0, out: JSON.stringify(checks) };
      if (args.includes("--watch")) return { status: watchStatus, out: "" };
      return { status: 0, out: "merged" };
    };
    return { calls, gh };
  };
  const merged = (calls) => calls.some((c) => c.startsWith("pr merge"));

  const project = root;
  const noGrant = github([{ name: "ci", bucket: "pass" }]);
  assert.equal(publish(13, { root, project, gh: noGrant.gh }).ok, false);
  assert.equal(merged(noGrant.calls), false, "no grant, no merge");

  setGrant("publish", true, { root });
  const unproven = github([{ name: "ci", bucket: "pass" }]);
  assert.match(publish(13, { root, project, gh: unproven.gh }).message, /no recorded proof/);
  assert.equal(merged(unproven.calls), false, "no verify row, no merge (the PR #13 case)");

  const { appendDecision } = await import("../log-decision.mjs");
  appendDecision({ log: path.join(project, ".gifisi", "decisions.tsv"), phase: "verify", decision: "tests", why: "before publish", evidence: "node scripts/run-tests.mjs", result: "pass" });
  const none = github([]);
  assert.match(publish(13, { root, project, gh: none.gh }).message, /has no checks/);
  assert.equal(merged(none.calls), false, "zero checks is not a pass");

  const failing = github([{ name: "ci", bucket: "pass" }, { name: "windows", bucket: "fail" }], 1);
  assert.match(publish(13, { root, project, gh: failing.gh }).message, /checks not passing: windows/);
  assert.equal(merged(failing.calls), false);

  const green = github([{ name: "ci", bucket: "pass" }, { name: "codeql", bucket: "pass" }]);
  assert.equal(publish(13, { root, gh: green.gh, project }).ok, true);
  assert.ok(merged(green.calls));
  assert.ok(!green.calls.some((c) => c.includes("--auto")), "never gh pr merge --auto");
});

test("the router sends every merge through autonomy.mjs publish", () => {
  const router = readFileSync(path.join(ROOT, "core", "harness", "router.md"), "utf8");
  assert.match(router, /merge it only with `node "\{\{HOME\}\}scripts\/autonomy\.mjs" publish <pr>`/);
  assert.match(router, /never `gh pr merge` directly/);
  assert.doesNotMatch(router, /gh pr merge --auto/);
});
