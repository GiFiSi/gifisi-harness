// Rule: test state never shares production state. A test copy of a workflow, job or service
// writes only to its own cursors, continuation points, queues and output targets.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { sharedState } from "../check-test-state.mjs";
import { numberedItems, parseFrontmatter, sections } from "../lib/frontmatter.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const SCRIPT = path.join(ROOT, "scripts", "check-test-state.mjs");

// Shaped after the 2026-12-02 incident: a test copy of an order-collector workflow still read and
// wrote the production continuation point.
const production = {
  name: "Order collector",
  nodes: [
    { name: "Read cursor", parameters: { table: "sync_state", key: "orders_last_id" } },
    { name: "Send report", parameters: { chatId: "120363000000000000@g.us" } },
  ],
  staticData: { lastId: 48211 },
  settings: { timezone: "America/Sao_Paulo" },
};

test("a test copy that keeps the production continuation point and outputs is caught", () => {
  const copy = structuredClone(production);
  copy.name = "Order collector (test)";
  const shared = sharedState(production, copy);
  assert.ok(shared.includes("nodes.0.parameters.key"));
  assert.ok(shared.includes("nodes.1.parameters.chatId"));
  assert.ok(shared.includes("staticData.lastId"));
  assert.ok(!shared.some((p) => p.startsWith("settings")), "non-state settings may stay equal");
});

test("a test copy with its own cursor, state and output passes, and the CLI exits 0", (t) => {
  const copy = structuredClone(production);
  copy.nodes[0].parameters.key = "orders_last_id_test";
  copy.nodes[1].parameters.chatId = "test-chat";
  copy.staticData.lastId = 0;
  assert.deepEqual(sharedState(production, copy), []);
  const dir = mkdtempSync(path.join(os.tmpdir(), "gifisi-test-state-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(path.join(dir, "prod.json"), JSON.stringify(production));
  writeFileSync(path.join(dir, "test.json"), JSON.stringify(copy));
  const ok = spawnSync(process.execPath, [SCRIPT, path.join(dir, "prod.json"), path.join(dir, "test.json")], { encoding: "utf8" });
  assert.equal(ok.status, 0, ok.stdout);
  writeFileSync(path.join(dir, "bad.json"), JSON.stringify(production));
  const bad = spawnSync(process.execPath, [SCRIPT, path.join(dir, "prod.json"), path.join(dir, "bad.json")], { encoding: "utf8" });
  assert.equal(bad.status, 1);
  assert.doesNotMatch(bad.stdout, /120363000000000000/, "values are never printed");
});

for (const name of ["bug-fix", "feature"]) {
  test(`the ${name} playbook makes the agent list every piece of state a test writes`, () => {
    const { body } = parseFrontmatter(readFileSync(path.join(ROOT, "core", "playbooks", `${name}.md`), "utf8"));
    const steps = numberedItems(sections(body).get("Steps") ?? "").join("\n");
    assert.match(steps, /list every piece of state the test writes/i);
    assert.match(steps, /check-test-state/);
  });
}

// --key names extra state keys literally; a pattern from the command line is never compiled as a regex.
test("--key adds a literal key name, and regex characters in it match only themselves", (t) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "gifisi-test-state-key-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const prod = { run: { "lote.atual": 7, loteXatual: 9 } };
  writeFileSync(path.join(dir, "prod.json"), JSON.stringify(prod));
  writeFileSync(path.join(dir, "test.json"), JSON.stringify(prod));
  const out = spawnSync(process.execPath, [SCRIPT, path.join(dir, "prod.json"), path.join(dir, "test.json"), "--key", "lote.atual"], { encoding: "utf8" });
  assert.equal(out.status, 1);
  assert.match(out.stdout, /shared {4}run\.lote\.atual/);
  assert.doesNotMatch(out.stdout, /loteXatual/);
});
