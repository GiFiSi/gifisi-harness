// Register the gifisi-harness hooks in agent settings files (~/.claude/settings.json and
// ~/.codex/hooks.json) without touching anyone else's hooks. A hook is ours when its command
// runs a script from a .gifisi-harness/scripts/ folder; every other entry keeps its content and
// order. Rerunning with the same wanted entries produces the same object, so nothing is written.
import { isDeepStrictEqual } from "node:util";

const OWN = /[\\/]\.gifisi-harness[\\/]scripts[\\/]/;
const isOwn = (hook) => typeof hook?.command === "string" && OWN.test(hook.command);
const command = (home, script) => `node "${home}scripts/${script}"`;

// home: the global harness home with a trailing slash and forward slashes (homeFor("global")).
export function claudeHooks(home) {
  return {
    UserPromptSubmit: [{ hooks: [{ type: "command", command: command(home, "harness-gate.mjs"), timeout: 10 }] }],
    Stop: [{ hooks: [{ type: "command", command: command(home, "checkpoint-hook.mjs"), timeout: 10 }] }],
  };
}

// The PreToolUse entry must stay synchronous: an async hook cannot deny a call.
export function codexHooks(home) {
  const gate = { type: "command", command: command(home, "codex-gate.mjs"), timeout: 10 };
  return {
    UserPromptSubmit: [{ hooks: [gate] }],
    PreToolUse: [{ matcher: ".*", hooks: [gate] }],
  };
}

export function mergeHooks(config, wanted) {
  const base = config && typeof config === "object" && !Array.isArray(config) ? config : {};
  const current = base.hooks && typeof base.hooks === "object" && !Array.isArray(base.hooks) ? base.hooks : {};
  const hooks = {};
  for (const event of new Set([...Object.keys(current), ...Object.keys(wanted)])) {
    const groups = Array.isArray(current[event]) ? current[event] : [];
    const kept = [];
    for (const group of groups) {
      const list = Array.isArray(group?.hooks) ? group.hooks : null;
      if (!list || !list.some(isOwn)) kept.push(group);
      else if (list.some((h) => !isOwn(h))) kept.push({ ...group, hooks: list.filter((h) => !isOwn(h)) });
    }
    const merged = [...kept, ...(wanted[event] ?? [])];
    if (merged.length || event in current) hooks[event] = merged;
  }
  return { ...base, hooks };
}

// Plan one settings file: { text } to write, { unchanged } or { skip } with the reason.
export function planHooksFile(existingText, wanted) {
  let config = {};
  if (existingText !== null && existingText.trim()) {
    try {
      config = JSON.parse(existingText.replace(/^﻿/, ""));
    } catch {
      return { skip: "(not valid JSON; hooks not registered)" };
    }
    if (config === null || typeof config !== "object" || Array.isArray(config)) return { skip: "(not a JSON object; hooks not registered)" };
  }
  const merged = mergeHooks(config, wanted);
  if (existingText !== null && isDeepStrictEqual(merged, config)) return { unchanged: "(hooks already registered)" };
  return { text: `${JSON.stringify(merged, null, 2)}\n` };
}
