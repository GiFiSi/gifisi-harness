// Tests for the hook registry: the installer adds the Claude gate and removes stale Codex entries.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { needsGate } from "../harness-gate.mjs";
import { claudeHooks, mergeHooks, planHooksFile } from "../lib/hook-registry.mjs";
import { installGlobal } from "../sync-harnesses.mjs";

const HOME = "C:/Users/someone/.gifisi-harness/";
const quiet = () => {};
const tmp = (t, prefix) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
};

// What an older install wrote for the removed Codex gate.
const OLD_CODEX_GATE = (home) => {
  const gate = { type: "command", command: `node "${home}scripts/codex-gate.mjs"`, timeout: 10 };
  return { UserPromptSubmit: [{ hooks: [gate] }], PreToolUse: [{ matcher: ".*", hooks: [gate] }] };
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
  const merged = mergeHooks({ hooks: { UserPromptSubmit: [{ hooks: [OTHER] }] } }, claudeHooks(HOME));
  assert.deepEqual(merged.hooks.UserPromptSubmit[0], { hooks: [OTHER] });
  assert.equal(merged.hooks.UserPromptSubmit.length, 2);
  assert.deepEqual(mergeHooks(merged, claudeHooks(HOME)), merged);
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

test("a global install with --hooks keeps existing settings and the second run writes nothing", (t) => {
  const home = tmp(t, "gifisi-hooks-home-");
  mkdirSync(path.join(home, ".claude"), { recursive: true });
  writeFileSync(path.join(home, ".claude", "settings.json"), JSON.stringify({ model: "sonnet", permissions: { allow: ["Bash(ls:*)"] } }));
  installGlobal(home, { out: quiet, hooks: true });
  const claude = JSON.parse(readFileSync(path.join(home, ".claude", "settings.json"), "utf8"));
  assert.equal(claude.model, "sonnet");
  assert.deepEqual(claude.permissions, { allow: ["Bash(ls:*)"] });
  assert.match(claude.hooks.UserPromptSubmit[0].hooks[0].command, /harness-gate.mjs"$/);
  assert.equal(installGlobal(home, { out: quiet, hooks: true }).writes, 0);
});

test("an install removes the Codex gate an older version registered and keeps every other entry", (t) => {
  const home = tmp(t, "gifisi-oldcodex-home-");
  mkdirSync(path.join(home, ".codex"), { recursive: true });
  const stale = mergeHooks(EXISTING_CODEX, OLD_CODEX_GATE(`${home.split(path.sep).join("/")}/.gifisi-harness/`));
  writeFileSync(path.join(home, ".codex", "hooks.json"), JSON.stringify(stale, null, 2));
  installGlobal(home, { out: quiet });
  const codex = readFileSync(path.join(home, ".codex", "hooks.json"), "utf8");
  assert.doesNotMatch(codex, /codex-gate.mjs/);
  assert.deepEqual(JSON.parse(codex).hooks, EXISTING_CODEX.hooks);
  assert.equal(installGlobal(home, { out: quiet }).writes, 0);
});

test("a global install without --hooks leaves agent settings alone", (t) => {
  const home = tmp(t, "gifisi-nohooks-home-");
  installGlobal(home, { out: quiet });
  assert.throws(() => readFileSync(path.join(home, ".claude", "settings.json")), /ENOENT/);
  assert.match(readFileSync(path.join(home, ".gemini", "GEMINI.md"), "utf8"), /gifisi-harness router/);
});

test("turning hooks off removes our entries from every client and keeps other tools'", (t) => {
  const home = tmp(t, "gifisi-hooksoff-home-");
  installGlobal(home, { out: quiet, hooks: true });
  for (const rel of [".claude/settings.json", ".codex/hooks.json", ".gemini/settings.json", ".cursor/hooks.json"]) {
    assert.match(readFileSync(path.join(home, rel), "utf8"), /harness-gate/, rel);
  }
  installGlobal(home, { out: quiet });
  for (const rel of [".claude/settings.json", ".codex/hooks.json", ".gemini/settings.json", ".cursor/hooks.json"]) {
    assert.doesNotMatch(readFileSync(path.join(home, rel), "utf8"), /harness-gate/, rel);
  }
  assert.equal(installGlobal(home, { out: quiet }).writes, 0);
});

test("the gate copied by a project install loads and prints the header", async (t) => {
  const { spawnSync } = await import("../lib/proc.mjs");
  const { installProject } = await import("../sync-harnesses.mjs");
  const project = tmp(t, "gifisi-project-gate-");
  installProject(project, { out: quiet });
  const result = spawnSync(process.execPath, [path.join(project, ".gifisi", "scripts", "harness-gate.mjs")], {
    input: JSON.stringify({ prompt: "corrigir o bug do carrinho que retorna 500", cwd: project }), encoding: "utf8",
  });
  assert.equal(result.stderr, "");
  assert.match(result.stdout, /\[GIFISI-HARNESS\] Task Type: Bug fix/);
});
