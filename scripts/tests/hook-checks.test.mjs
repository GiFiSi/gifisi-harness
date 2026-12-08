// A hook the installer registers cannot ship without a test of the installed copy and a
// real-session observation: the deleted Codex gate had unit tests and never ran for real.
import assert from "node:assert/strict";
import { test } from "node:test";
import { checkRegisteredHooks, registeredScripts } from "../lib/hook-checks.mjs";

const proven = (script) => ({ script, test: `${script} works`, observed: "session x" });
const testsText = 'test("harness-gate.mjs works", () => {}); test("checkpoint-hook.mjs works", () => {});';

test("the installer's Claude hooks are the gate, the checkpoint, the context guard and the push guard", () => {
  assert.deepEqual(registeredScripts(), ["checkpoint-hook.mjs", "context-guard.mjs", "harness-gate.mjs", "push-guard.mjs"]);
});

test("a registered hook missing from the manifest fails, as the Codex gate would have", () => {
  const problems = checkRegisteredHooks({ declared: [proven("harness-gate.mjs")], registered: ["harness-gate.mjs", "codex-gate.mjs"], testsText });
  assert.match(problems.join("\n"), /codex-gate\.mjs is registered by the installer but not declared/);
});

test("a declared hook needs an existing test and a real-session observation", () => {
  const noObservation = { script: "harness-gate.mjs", test: "harness-gate.mjs works", observed: " " };
  assert.match(checkRegisteredHooks({ declared: [noObservation], registered: ["harness-gate.mjs"], testsText }).join(), /must point at a real agent session/);
  const missingTest = { script: "harness-gate.mjs", test: "nowhere", observed: "s" };
  assert.match(checkRegisteredHooks({ declared: [missingTest], registered: ["harness-gate.mjs"], testsText }).join(), /test "nowhere" not found/);
  assert.deepEqual(checkRegisteredHooks({ declared: ["harness-gate.mjs", "checkpoint-hook.mjs"].map(proven), registered: ["checkpoint-hook.mjs", "harness-gate.mjs"], testsText }), []);
});

test("a declared hook the installer no longer registers must be removed", () => {
  assert.match(checkRegisteredHooks({ declared: [proven("old.mjs")], registered: [], testsText }).join(), /no longer registers; remove it/);
});
