// Register the gifisi-harness gate in every agent that takes hooks: Claude Code
// (~/.claude/settings.json), Codex (~/.codex/hooks.json), Gemini CLI (~/.gemini/settings.json),
// Cursor (~/.cursor/hooks.json, flat) and Copilot (.github/hooks/*.json in a repo, flat),
// without touching anyone else's hooks. A hook is ours when its command
// runs a script from a .gifisi-harness/scripts/ folder; every other entry keeps its content and
// order. Rerunning with the same wanted entries produces the same object, so nothing is written.
import { isDeepStrictEqual } from "node:util";

const OWN = /(?:^|[\\/\s\"'])\.gifisi(?:-harness)?[\\/]scripts[\\/]/;
const isOwn = (hook) => typeof hook?.command === "string" && OWN.test(hook.command);
const command = (home, script) => `node "${home}scripts/${script}"`;

// home: the global harness home with a trailing slash and forward slashes (homeFor("global")).
export function claudeHooks(home) {
  return {
    UserPromptSubmit: [{ hooks: [
      { type: "command", command: command(home, "harness-gate.mjs"), timeout: 10 },
      { type: "command", command: command(home, "context-guard.mjs"), timeout: 10 },
    ] }],
    PreToolUse: [{ matcher: "Bash|PowerShell", hooks: [{ type: "command", command: command(home, "push-guard.mjs"), timeout: 30 }] }],
    Stop: [{ hooks: [{ type: "command", command: command(home, "checkpoint-hook.mjs"), timeout: 10 }] }],
  };
}

// Codex hooks.json has the same matcher-group shape as Claude Code and plain stdout is
// added context, so the same gate runs there. Only the gate: context-guard reads a Claude
// transcript and push-guard a Claude tool payload, neither verified on Codex.
export function codexHooks(home) {
  return {
    UserPromptSubmit: [{ hooks: [{ type: "command", command: `${command(home, "harness-gate.mjs")} --agent=codex`, timeout: 10 }] }],
  };
}

// Gemini CLI settings.json: same matcher-group shape, BeforeAgent event, timeout in ms,
// JSON additionalContext out (the gate's --agent=gemini adapter).
export function geminiHooks(home) {
  return {
    BeforeAgent: [{ hooks: [{ type: "command", command: `${command(home, "harness-gate.mjs")} --agent=gemini`, timeout: 10000 }] }],
  };
}

// Cursor ~/.cursor/hooks.json is flat: {version:1, hooks:{beforeSubmitPrompt:[{command}]}}.
export function cursorHooks(home) {
  return {
    beforeSubmitPrompt: [{ command: `${command(home, "harness-gate.mjs")} --agent=cursor`, timeout: 10 }],
  };
}

// Copilot reads .github/hooks/*.json in a repo (default branch), flat per event with
// bash/powershell command keys. command here is repo-relative (project install).
export function copilotHooks(gateCommand) {
  return {
    userPromptSubmitted: [{ bash: gateCommand, powershell: gateCommand, timeoutSec: 10 }],
  };
}

const flatOwn = (entry) => [entry?.command, entry?.bash, entry?.powershell]
  .some((c) => typeof c === "string" && OWN.test(c));

// Parse one hooks/settings file: { config }, or { skip } when it is not a JSON object.
// A UTF-8 BOM from a Windows editor is stripped before parsing, for every client.
function parseHooksConfig(existingText) {
  if (existingText === null || !existingText.trim()) return { config: {} };
  let config;
  try { config = JSON.parse(existingText.replace(/^\uFEFF/, "")); }
  catch { return { skip: "(not valid JSON; hooks not registered)" }; }
  if (config === null || typeof config !== "object" || Array.isArray(config)) {
    return { skip: "(not a JSON object; hooks not registered)" };
  }
  return { config };
}

const hooksOf = (config) =>
  config.hooks && typeof config.hooks === "object" && !Array.isArray(config.hooks) ? config.hooks : {};

// Shared plan tail: unchanged when the merge reproduces the file, else the new text.
function finishPlan(existingText, config, merged) {
  if (existingText !== null && isDeepStrictEqual(merged, config)) return { unchanged: "(hooks already registered)" };
  return { text: `${JSON.stringify(merged, null, 2)}\n` };
}

// Merge flat hook files (Cursor, Copilot): keep other tools' entries, replace ours.
// wanted = {} removes our entries and keeps everyone else's (hooks turned off).
export function planFlatHooksFile(existingText, wanted, extra = {}) {
  const parsed = parseHooksConfig(existingText);
  if (parsed.skip) return parsed;
  const { config } = parsed;
  const current = hooksOf(config);
  const hooks = {};
  for (const event of new Set([...Object.keys(current), ...Object.keys(wanted)])) {
    const kept = (Array.isArray(current[event]) ? current[event] : []).filter((e) => !flatOwn(e));
    const merged = [...kept, ...(wanted[event] ?? [])];
    if (merged.length || event in current) hooks[event] = merged;
  }
  const merged = { ...extra, ...config, hooks };
  // A file with no hooks of ours (or none at all) is left byte-identical, not reformatted.
  if (!("hooks" in config) && Object.keys(hooks).length === 0) delete merged.hooks;
  return finishPlan(existingText, config, merged);
}

export function mergeHooks(config, wanted) {
  const base = config && typeof config === "object" && !Array.isArray(config) ? config : {};
  const current = hooksOf(base);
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
  if (!("hooks" in base) && Object.keys(hooks).length === 0) return base;
  return { ...base, hooks };
}

// Plan one settings file: { text } to write, { unchanged } or { skip } with the reason.
// wanted = {} removes our entries and keeps everyone else's (hooks turned off).
export function planHooksFile(existingText, wanted) {
  const parsed = parseHooksConfig(existingText);
  if (parsed.skip) return parsed;
  return finishPlan(existingText, parsed.config, mergeHooks(parsed.config, wanted));
}
