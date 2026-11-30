// Throwaway prototype hook for Codex. Logs every event it receives and, depending on the mode,
// injects a marker line (UserPromptSubmit) and denies the first tool call of each turn (PreToolUse).
// Usage from hooks.json: node hook.mjs <inject|gate> <dir>
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const [mode, dir] = process.argv.slice(2);
const log = (row) => appendFileSync(path.join(dir, "events.jsonl"), `${JSON.stringify({ mode, ...row })}\n`);

try {
  const p = JSON.parse(readFileSync(0, "utf8"));
  const event = p.hook_event_name;
  const turn = p.turn_id ?? p.session_id ?? "no-id";
  const row = {
    event, tool: p.tool_name, turnId: p.turn_id ?? null, hasSession: Boolean(p.session_id),
    hasTranscript: Boolean(p.transcript_path), keys: Object.keys(p).sort(),
    command: String(p.tool_input?.command ?? "").slice(0, 80),
  };

  if (event === "UserPromptSubmit") {
    log({ ...row, action: "inject" });
    process.stdout.write("[PROTO] Before any tool call, your first output line must be exactly: [PROTO] header printed\n");
  } else if (event === "PreToolUse" && mode === "gate") {
    const stateFile = path.join(dir, "denied-turns.json");
    const denied = existsSync(stateFile) ? JSON.parse(readFileSync(stateFile, "utf8")) : [];
    if (!denied.includes(turn)) {
      writeFileSync(stateFile, JSON.stringify([...denied, turn]));
      log({ ...row, action: "deny" });
      process.stdout.write(JSON.stringify({ hookSpecificOutput: {
        hookEventName: "PreToolUse", permissionDecision: "deny",
        permissionDecisionReason: "[PROTO] blocked: print the line '[PROTO] header printed' as text first, then retry the same command.",
      } }));
    } else {
      log({ ...row, action: "allow" });
    }
  } else {
    log({ ...row, action: "log-only" });
  }
} catch (error) {
  log({ event: "hook-error", message: String(error?.message ?? error) });
}
