// Tests for the hook registry (installer side) and the Codex gate (runtime side).
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { handle } from "../codex-gate.mjs";
import { needsGate } from "../harness-gate.mjs";
import { claudeHooks, codexHooks, mergeHooks, planHooksFile } from "../lib/hook-registry.mjs";
import { installGlobal } from "../sync-harnesses.mjs";

const HOME = "C:/Users/someone/.gifisi-harness/";
const quiet = () => {};
const tmp = (t, prefix) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
};

// Shaped like a real ~/.codex/hooks.json that already had another tool's async hooks.
const OTHER = { type: "command", command: "'C:\\node.exe' 'C:\\tools\\other\\hook.mjs'", async: true, timeout: 5 };
const EXISTING_CODEX = {
  hooks: {
    SessionStart: [{ hooks: [OTHER] }],
    UserPromptSubmit: [{ hooks: [OTHER] }],
    PreToolUse: [{ hooks: [OTHER] }],
  },
};

test("a task notification prompt from the client does not get the gate", () => {
  const notification = "<task-notification>\n<task-id>watv9qrxa</task-id>\n<tool-use-id>toolu_01AxRiJ816y5UbbQAPQmKda8</tool-use-id>\n<output-file>C:\\Users\\x\\tasks\\watv9qrxa.output</output-file>\n<status>completed</status>\n<summary>Dynamic workflow finished with a long summary of the work</summary>\n</task-notification>";
  assert.equal(needsGate(notification), false);
  assert.equal(needsGate("<side-sessions-event>\nsession local_1 ended its turn and reported results\n</side-sessions-event>"), false);
  assert.equal(needsGate("corrigir o bug do carrinho que retorna 500"), true);
});

test("merging keeps other tools' hooks and adds ours once", () => {
  const merged = mergeHooks(EXISTING_CODEX, codexHooks(HOME));
  assert.deepEqual(merged.hooks.SessionStart, EXISTING_CODEX.hooks.SessionStart);
  assert.deepEqual(merged.hooks.UserPromptSubmit[0], { hooks: [OTHER] });
  assert.equal(merged.hooks.UserPromptSubmit.length, 2);
  assert.equal(merged.hooks.PreToolUse[1].matcher, ".*");
  assert.equal(merged.hooks.PreToolUse[1].hooks[0].async, undefined, "a deny needs a synchronous hook");
  assert.deepEqual(mergeHooks(merged, codexHooks(HOME)), merged);
});

test("a moved harness home replaces our old entry instead of adding a second one", () => {
  const old = mergeHooks({}, claudeHooks("/old/home/.gifisi-harness/"));
  const moved = mergeHooks(old, claudeHooks(HOME));
  assert.equal(moved.hooks.UserPromptSubmit.length, 1);
  assert.match(moved.hooks.UserPromptSubmit[0].hooks[0].command, /someone/);
});

test("an already registered hook means no write, and broken JSON is skipped", () => {
  const done = `${JSON.stringify(mergeHooks({ model: "sonnet" }, claudeHooks(HOME)), null, 2)}\n`;
  assert.deepEqual(planHooksFile(done, claudeHooks(HOME)), { unchanged: "(hooks already registered)" });
  assert.ok(planHooksFile("{ not json", claudeHooks(HOME)).skip);
  assert.ok(planHooksFile("[]", claudeHooks(HOME)).skip);
  assert.match(planHooksFile(null, claudeHooks(HOME)).text, /harness-gate\.mjs/);
});

test("a global install with --hooks and --codex-hooks keeps existing hooks and the second run writes nothing", (t) => {
  const home = tmp(t, "gifisi-hooks-home-");
  mkdirSync(path.join(home, ".codex"), { recursive: true });
  mkdirSync(path.join(home, ".claude"), { recursive: true });
  writeFileSync(path.join(home, ".codex", "hooks.json"), JSON.stringify(EXISTING_CODEX, null, 2));
  writeFileSync(path.join(home, ".claude", "settings.json"), JSON.stringify({ model: "sonnet", permissions: { allow: ["Bash(ls:*)"] } }));
  installGlobal(home, { out: quiet, hooks: true, codexHooks: true });
  const codex = JSON.parse(readFileSync(path.join(home, ".codex", "hooks.json"), "utf8"));
  const claude = JSON.parse(readFileSync(path.join(home, ".claude", "settings.json"), "utf8"));
  assert.deepEqual(codex.hooks.SessionStart, EXISTING_CODEX.hooks.SessionStart);
  assert.match(codex.hooks.PreToolUse.at(-1).hooks[0].command, /codex-gate\.mjs"$/);
  assert.equal(claude.model, "sonnet");
  assert.deepEqual(claude.permissions, { allow: ["Bash(ls:*)"] });
  assert.match(claude.hooks.UserPromptSubmit[0].hooks[0].command, /harness-gate\.mjs"$/);
  assert.equal(installGlobal(home, { out: quiet, hooks: true, codexHooks: true }).writes, 0);
});

test("--hooks alone takes the Codex gate out of hooks.json and keeps every other entry", (t) => {
  const home = tmp(t, "gifisi-nocodex-home-");
  installGlobal(home, { out: quiet, hooks: true, codexHooks: true });
  writeFileSync(path.join(home, ".codex", "hooks.json"), JSON.stringify(mergeHooks(EXISTING_CODEX, codexHooks(`${home.split(path.sep).join("/")}/.gifisi-harness/`)), null, 2));
  installGlobal(home, { out: quiet, hooks: true });
  const codex = readFileSync(path.join(home, ".codex", "hooks.json"), "utf8");
  assert.doesNotMatch(codex, /codex-gate\.mjs/);
  assert.deepEqual(JSON.parse(codex).hooks.PreToolUse, EXISTING_CODEX.hooks.PreToolUse);
  const claude = readFileSync(path.join(home, ".claude", "settings.json"), "utf8");
  assert.match(claude, /harness-gate\.mjs/);
  assert.equal(installGlobal(home, { out: quiet, hooks: true }).writes, 0);
});

test("a global install without --hooks leaves agent settings alone", (t) => {
  const home = tmp(t, "gifisi-nohooks-home-");
  installGlobal(home, { out: quiet });
  assert.throws(() => readFileSync(path.join(home, ".claude", "settings.json")), /ENOENT/);
});

test("the Codex gate denies the first tool call of a real task once, with the header", (t) => {
  const file = path.join(tmp(t, "gifisi-codex-gate-"), "codex-gate.json");
  const base = { turn_id: "turn-1", cwd: process.cwd() };
  const injected = handle({ ...base, hook_event_name: "UserPromptSubmit", prompt: "corrigir o bug do carrinho que retorna 500" }, file);
  assert.match(injected, /Task Type: Bug fix/);
  const first = JSON.parse(handle({ ...base, hook_event_name: "PreToolUse", tool_name: "shell" }, file));
  assert.equal(first.hookSpecificOutput.permissionDecision, "deny");
  assert.match(first.hookSpecificOutput.permissionDecisionReason, /\[GIFISI-HARNESS\] Task Type: Bug fix/);
  assert.equal(handle({ ...base, hook_event_name: "PreToolUse", tool_name: "shell" }, file), null);
});

test("the Codex gate never denies a turn whose prompt it skipped", (t) => {
  const file = path.join(tmp(t, "gifisi-codex-skip-"), "codex-gate.json");
  for (const prompt of ["ok", "/model gpt", "<task-notification>\n<status>completed</status>\n</task-notification>"]) {
    const turn = { turn_id: `t-${prompt}`, cwd: process.cwd() };
    assert.equal(handle({ ...turn, hook_event_name: "UserPromptSubmit", prompt }, file), null, prompt);
    assert.equal(handle({ ...turn, hook_event_name: "PreToolUse" }, file), null, prompt);
  }
  assert.equal(handle({ hook_event_name: "PreToolUse" }, file), null, "no turn id fails open");
});

test("the Codex gate state keeps only the most recent turns", (t) => {
  const file = path.join(tmp(t, "gifisi-codex-prune-"), "codex-gate.json");
  for (let i = 0; i < 60; i++) handle({ turn_id: `t${i}`, cwd: process.cwd(), hook_event_name: "UserPromptSubmit", prompt: "corrigir o bug do carrinho" }, file);
  const turns = JSON.parse(readFileSync(file, "utf8")).turns;
  assert.equal(turns.length, 50);
  assert.equal(turns.at(-1).id, "t59");
});

test("the gate copied by a project install loads and prints the header", async (t) => {
  const { spawnSync } = await import("node:child_process");
  const { installProject } = await import("../sync-harnesses.mjs");
  const project = tmp(t, "gifisi-project-gate-");
  installProject(project, { out: quiet });
  const result = spawnSync(process.execPath, [path.join(project, ".gifisi", "scripts", "harness-gate.mjs")], {
    input: JSON.stringify({ prompt: "corrigir o bug do carrinho que retorna 500", cwd: project }), encoding: "utf8",
  });
  assert.equal(result.stderr, "");
  assert.match(result.stdout, /\[GIFISI-HARNESS\] Task Type: Bug fix/);
});

test("the Codex gate copied by a global install loads and denies once", async (t) => {
  const { spawnSync } = await import("node:child_process");
  const home = tmp(t, "gifisi-global-codex-");
  installGlobal(home, { out: quiet, hooks: true, codexHooks: true });
  const script = path.join(home, ".gifisi-harness", "scripts", "codex-gate.mjs");
  const env = { ...process.env, GIFISI_STATE_DIR: path.join(home, "state"), GIFISI_UPDATE_CHECK: "0" };
  const run = (event) => spawnSync(process.execPath, [script], { input: JSON.stringify(event), encoding: "utf8", env });
  run({ hook_event_name: "UserPromptSubmit", turn_id: "t1", cwd: home, prompt: "corrigir o bug do carrinho que retorna 500" });
  const denied = run({ hook_event_name: "PreToolUse", turn_id: "t1", tool_name: "shell" });
  assert.equal(denied.stderr, "");
  assert.equal(JSON.parse(denied.stdout).hookSpecificOutput.permissionDecision, "deny");
});
