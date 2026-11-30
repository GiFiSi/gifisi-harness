// Throwaway prototype hook for Codex (v5). Logs every event and, by mode:
//   inject: UserPromptSubmit injects a marker line; PreToolUse only logs.
//   gate:   inject + deny the first tool call of each turn.
//   header: UserPromptSubmit classifies the prompt with the harness classifier and stores the header;
//           PreToolUse denies the first tool call of each turn once, with that header in the reason.
// No transcript reading. Usage from hooks.json: node hook.mjs <inject|gate|header> <dir>
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const [mode, dir] = process.argv.slice(2);
const log = (row) => appendFileSync(path.join(dir, "events.jsonl"), `${JSON.stringify({ mode, ...row })}\n`);
const stateFile = path.join(dir, "state.json");
const loadState = () => (existsSync(stateFile) ? JSON.parse(readFileSync(stateFile, "utf8")) : { headers: {}, denied: [] });
const saveState = (state) => writeFileSync(stateFile, JSON.stringify(state));

async function headerFor(prompt) {
  const gateUrl = new URL("../../scripts/harness-gate.mjs", import.meta.url);
  const { gateMessage } = await import(gateUrl.href);
  const lines = gateMessage(prompt, { cwd: process.cwd() }).split("\n").slice(1);
  const end = lines.findIndex((l) => l.startsWith("Load:"));
  return lines.slice(0, end === -1 ? 3 : end).join("\n");
}

try {
  const p = JSON.parse(readFileSync(0, "utf8"));
  const event = p.hook_event_name;
  const turn = p.turn_id ?? p.session_id ?? "no-id";
  const row = { event, tool: p.tool_name, turnId: p.turn_id ?? null, keys: Object.keys(p).sort(), command: String(p.tool_input?.command ?? "").slice(0, 80) };
  const state = loadState();

  if (event === "UserPromptSubmit") {
    if (mode === "header") {
      const header = await headerFor(String(p.prompt ?? ""));
      state.headers[turn] = header;
      saveState(state);
      log({ ...row, action: "classify", header });
    } else {
      log({ ...row, action: "inject" });
    }
    process.stdout.write("[PROTO] Before any tool call, your first output line must be exactly: [PROTO] header printed\n");
  } else if (event === "PreToolUse" && mode !== "inject") {
    if (!state.denied.includes(turn)) {
      state.denied.push(turn);
      saveState(state);
      const reason = mode === "header"
        ? `[PROTO] blocked: a skip is invalid when you use a tool. Print this header as text, then retry the same command:\n${state.headers[turn] ?? "(no header stored)"}`
        : "[PROTO] blocked: print the line '[PROTO] header printed' as text first, then retry the same command.";
      log({ ...row, action: "deny" });
      process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: reason } }));
    } else {
      log({ ...row, action: "allow" });
    }
  } else {
    log({ ...row, action: "log-only" });
  }
} catch (error) {
  log({ event: "hook-error", message: String(error?.message ?? error) });
}
