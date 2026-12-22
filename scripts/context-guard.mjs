#!/usr/bin/env node
// UserPromptSubmit hook: the context rotation rule as structure. A chat that keeps growing is
// re-read in full on every turn, so cost and usage-limit burn grow with it; a rule written only as
// text was not followed, so this hook measures the chat and injects the rule into the agent's
// context. It never blocks the prompt.
//
// Context size: the usage figure of the last assistant reply in the transcript (input, cache and
// output tokens), or the size a compaction recorded when one came after it. Only when the
// whole transcript carries neither is the file size used, divided by bytesPerToken.
//
// Silent below the warn limit, for GIFISI_CONTEXT_GUARD=0, and on any error: exit 0, no output.
// Limits: core/harness/limits.json, overridden by GIFISI_CONTEXT_WARN and GIFISI_CONTEXT_MAX.
import { closeSync, openSync, readFileSync, readSync, fstatSync } from "node:fs";
import path from "node:path";
import { HARNESS_ROOT, isMain, toPosix } from "./lib/paths.mjs";

const DEFAULTS = { warn: 200000, max: 350000, bytesPerToken: 12 };
// How much of the end of the transcript is searched for the last usage figure.
const TAIL_BYTES = 8 * 1024 * 1024;

const positive = (value) => {
  const n = typeof value === "string" && value.trim() === "" ? Number.NaN : Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
};

export function loadLimits({ root = HARNESS_ROOT, env = process.env } = {}) {
  let config = {};
  try {
    const parsed = JSON.parse(readFileSync(path.join(root, "core", "harness", "limits.json"), "utf8"));
    if (parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)) config = parsed;
  } catch {
    config = {};
  }
  const bytesPerToken = positive(config.bytesPerToken) ?? DEFAULTS.bytesPerToken;
  const warn = positive(env.GIFISI_CONTEXT_WARN) ?? positive(config.warn) ?? DEFAULTS.warn;
  const max = positive(env.GIFISI_CONTEXT_MAX) ?? positive(config.max) ?? DEFAULTS.max;
  return warn < max ? { warn, max, bytesPerToken } : { warn: DEFAULTS.warn, max: DEFAULTS.max, bytesPerToken };
}

function readTail(file) {
  const fd = openSync(file, "r");
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile()) return null;
    const { size } = stat;
    const start = Math.max(0, size - TAIL_BYTES);
    const buffer = Buffer.alloc(size - start);
    let read = 0;
    while (read < buffer.length) {
      const n = readSync(fd, buffer, read, buffer.length - read, start + read);
      if (n === 0) break;
      read += n;
    }
    let text = buffer.subarray(0, read).toString("utf8");
    if (start > 0) text = text.slice(text.indexOf("\n") + 1);
    return { size, whole: start === 0, text };
  } finally {
    closeSync(fd);
  }
}

// { tokens, source } or null when the size cannot be told.
export function estimateTokens(file, bytesPerToken = DEFAULTS.bytesPerToken) {
  const tail = readTail(file);
  if (!tail) return null;
  const lines = tail.text.split("\n");
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i];
    if (!line.includes('"usage"') && !line.includes("compact_boundary")) continue;
    let entry;
    try {
      entry = JSON.parse(line);
    } catch {
      continue;
    }
    if (entry === null || typeof entry !== "object" || entry.isSidechain) continue;
    if (entry.type === "system" && entry.subtype === "compact_boundary") {
      const after = positive(entry.compactMetadata?.postTokens);
      if (after) return { tokens: after, source: "compaction" };
      continue;
    }
    const usage = entry.type === "assistant" ? entry.message?.usage : null;
    if (!usage) continue;
    const tokens = ["input_tokens", "cache_creation_input_tokens", "cache_read_input_tokens", "output_tokens"].reduce((sum, key) => sum + (positive(usage[key]) ?? 0), 0);
    if (tokens > 0) return { tokens, source: "usage" };
  }
  return tail.whole ? { tokens: Math.round(tail.size / bytesPerToken), source: "size" } : null;
}

const kilo = (tokens) => (tokens >= 1000 ? `${Math.round(tokens / 1000)}k` : String(Math.round(tokens)));

// The text to inject for this size, or null below the warn limit.
export function contextMessage(tokens, limits, home = toPosix(HARNESS_ROOT)) {
  if (tokens < limits.warn) return null;
  const size = `[gifisi-harness context guard] This chat holds about ${kilo(tokens)} tokens of context (warn at ${kilo(limits.warn)}, rotate at ${kilo(limits.max)}). Every turn re-reads all of it, so cost and usage-limit burn grow with it.`;
  if (tokens < limits.max) {
    return `${size} Plan a rotation soon: finish the current unit of work, then run \`${home}/core/playbooks/pause-safely.md\` and continue in a fresh session with \`${home}/core/playbooks/session-pickup.md\`. Until then, use a cheaper model for mechanical work (\`/model\`, or the \`model\` option of a subagent), send bulk reading to subagents, and do not repeat research the trail already holds.`;
  }
  return `${size} The limit is passed. Before any other work, including the user's request: run \`${home}/core/playbooks/pause-safely.md\` to leave the handoff, then start a successor session that begins with \`${home}/core/playbooks/session-pickup.md\` (the client's new-session action, or ask the user to open a new chat and say "continue where we left off"). Tell the user in one plain sentence, in their language, that you rotated the chat and why. Do not carry on with the task in this chat except to answer what the handoff needs.`;
}

function main() {
  try {
    if (process.env.GIFISI_CONTEXT_GUARD === "0") return;
    const event = JSON.parse(readFileSync(0, "utf8"));
    if (event === null || typeof event !== "object" || Array.isArray(event) || typeof event.transcript_path !== "string" || !event.transcript_path) return;
    const limits = loadLimits();
    const estimate = estimateTokens(event.transcript_path, limits.bytesPerToken);
    const message = estimate && contextMessage(estimate.tokens, limits);
    if (message) process.stdout.write(`${message}\n`);
  } catch {
    // Fail open: the prompt goes through.
  }
}

if (isMain(import.meta.url)) main();
