#!/usr/bin/env node
// Codex hook for UserPromptSubmit and PreToolUse. Codex ignores text a UserPromptSubmit hook
// prints, so the classified header reaches the model another way: the prompt hook stores it
// for the turn, and the first tool call of that turn is denied once with the header in the
// reason. The model prints the header and retries; later calls in the turn pass.
//
// No header is stored for prompts the gate skips ("ok", slash commands, system messages), so
// those turns are never denied. Any error fails open: exit 0, no output, the call proceeds.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { gateMessage, gateSignal, needsGate } from "./harness-gate.mjs";
import { HARNESS_ROOT, isMain, stateDir } from "./lib/paths.mjs";
import { updateLine } from "./lib/update-check.mjs";

const KEEP_TURNS = 50;

export function stateFile() {
  return path.join(stateDir(), "codex-gate.json");
}

function loadTurns(file) {
  try {
    const turns = JSON.parse(readFileSync(file, "utf8"))?.turns;
    return Array.isArray(turns) ? turns : [];
  } catch {
    return [];
  }
}

function saveTurns(file, turns) {
  mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify({ turns: turns.slice(-KEEP_TURNS) }));
  renameSync(tmp, file);
}

export function denyReason(prompt, cwd, update = null) {
  const { header, load, adopt } = gateSignal(prompt, { cwd });
  return [
    "[gifisi-harness gate] Blocked once for this turn. Print this header as text, writing Reason and Done Predicate in the user's language, then retry the same command and follow the playbook:",
    header,
    load,
    ...(adopt ? [adopt] : []),
    ...(update ? [update] : []),
  ].join("\n");
}

// Returns what to print on stdout, or null for nothing. update: the update-check line, if any.
export function handle(event, file = stateFile(), update = null) {
  const turn = event.turn_id ?? event.session_id;
  if (typeof turn !== "string" || !turn) return null;
  const cwd = typeof event.cwd === "string" && event.cwd ? event.cwd : process.cwd();
  const turns = loadTurns(file).filter((t) => t?.id !== turn || event.hook_event_name !== "UserPromptSubmit");

  if (event.hook_event_name === "UserPromptSubmit") {
    const prompt = typeof event.prompt === "string" ? event.prompt : "";
    if (!needsGate(prompt)) return null;
    saveTurns(file, [...turns, { id: turn, reason: denyReason(prompt, cwd, update), denied: false }]);
    return gateMessage(prompt, { cwd, update });
  }

  if (event.hook_event_name === "PreToolUse") {
    const entry = turns.find((t) => t?.id === turn);
    if (!entry || entry.denied || typeof entry.reason !== "string") return null;
    entry.denied = true;
    saveTurns(file, turns);
    return JSON.stringify({
      hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: entry.reason },
    });
  }
  return null;
}

async function main() {
  try {
    if (process.env.GIFISI_GATE === "0") return;
    const event = JSON.parse(readFileSync(0, "utf8"));
    if (event === null || typeof event !== "object" || Array.isArray(event)) return;
    const asksUpdate = event.hook_event_name === "UserPromptSubmit" && needsGate(event.prompt);
    const update = asksUpdate ? await updateLine({ root: HARNESS_ROOT, stateDir: stateDir() }).catch(() => null) : null;
    const out = handle(event, stateFile(), update);
    if (out) process.stdout.write(`${out}\n`);
  } catch {
    // Fail open.
  }
}

if (isMain(import.meta.url)) await main();
