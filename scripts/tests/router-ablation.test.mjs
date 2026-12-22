// Ablation repertoire: every labelled case in the repo, always-on vs stub vs no prose.
import assert from "node:assert/strict";
import { test } from "node:test";
import { ablation, accuracy, allCases, stubOf } from "../router-ablation.mjs";
import { formatGateOutput, promptOf, cwdOf } from "../harness-gate.mjs";
import { codexHooks, copilotHooks, cursorHooks, geminiHooks, planFlatHooksFile, planHooksFile } from "../lib/hook-registry.mjs";

test("ablation covers the full labelled repertoire and measures the cost delta", () => {
  assert.ok(allCases().length >= 100, `only ${allCases().length} cases`);
  const { variants, classifier } = ablation();
  const [full, stub, none] = variants;
  assert.ok(full.chars > stub.chars && stub.chars > none.chars);
  assert.equal(full.features["correction ladder (5 tiers)"], true);
  assert.equal(stub.features["routes table"], true);
  assert.equal(stub.features["autonomy limits"], false);
  assert.ok(classifier.lenientPct >= 80, `lenient ${classifier.lenientPct}%`);
});

test("ablation guards fail loud instead of dividing by zero or cutting blind", () => {
  assert.throws(() => stubOf("# router without the section"), /no "## 3\." heading/);
  assert.throws(() => accuracy([], []), /no labelled routing cases/);
  assert.equal(stubOf("a\n## 3. Done\nb"), "a");
});

test("both hook planners strip a UTF-8 BOM before parsing", () => {
  const bom = "\uFEFF";
  assert.match(planHooksFile(`${bom}{}`, codexHooks("/home/x/.gifisi-harness/")).text, /harness-gate/);
  assert.match(planFlatHooksFile(`${bom}{}`, cursorHooks("/home/x/.gifisi-harness/"), { version: 1 }).text, /harness-gate/);
});

test("the same gate message is wrapped per agent", () => {
  assert.equal(formatGateOutput("claude", "msg"), "msg");
  assert.equal(formatGateOutput("codex", "msg"), "msg");
  assert.match(formatGateOutput("gemini", "msg"), /additionalContext/);
  assert.deepEqual(JSON.parse(formatGateOutput("cursor", null)), { continue: true });
  assert.match(formatGateOutput("cursor", "msg"), /additional_context/);
  assert.match(formatGateOutput("copilot", "msg"), /additionalContext/);
  assert.equal(promptOf({ userPrompt: "oi tudo bem aqui" }), "oi tudo bem aqui");
  assert.equal(cwdOf({ workspace_roots: ["/tmp/x"] }), "/tmp/x");
});

test("hook registries for Codex, Gemini, Cursor and Copilot point at the same gate", () => {
  const home = "/home/x/.gifisi-harness/";
  assert.match(codexHooks(home).UserPromptSubmit[0].hooks[0].command, /harness-gate\.mjs" --agent=codex/);
  assert.match(geminiHooks(home).BeforeAgent[0].hooks[0].command, /--agent=gemini/);
  assert.equal(geminiHooks(home).BeforeAgent[0].hooks[0].timeout, 10000);
  assert.match(cursorHooks(home).beforeSubmitPrompt[0].command, /--agent=cursor/);
  assert.match(copilotHooks('node ".gifisi/scripts/harness-gate.mjs" --agent=copilot').userPromptSubmitted[0].bash, /--agent=copilot/);
  const other = JSON.stringify({ version: 1, hooks: { beforeSubmitPrompt: [{ command: "other-tool" }] } });
  const merged = JSON.parse(planFlatHooksFile(other, cursorHooks(home), { version: 1 }).text);
  assert.equal(merged.hooks.beforeSubmitPrompt.length, 2);
  assert.equal(planFlatHooksFile(JSON.stringify(merged), cursorHooks(home), { version: 1 }).unchanged, "(hooks already registered)");
});
