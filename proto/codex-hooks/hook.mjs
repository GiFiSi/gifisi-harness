// Throwaway prototype hook for Codex (v4). Logs every event and, by mode:
//   inject: UserPromptSubmit injects a marker line; PreToolUse only logs.
//   gate:   inject + deny the first tool call of each turn.
//   real:   inject + deny a tool call only while the transcript has no real gifisi header or skip
//           line after the current prompt, at most twice per turn.
// Usage from hooks.json: node hook.mjs <inject|gate|real> <dir>
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const [mode, dir] = process.argv.slice(2);
const log = (row) => appendFileSync(path.join(dir, "events.jsonl"), `${JSON.stringify({ mode, ...row })}\n`);

// A real header or skip line, not the placeholder text of the router ("Task Type: <category>", "skip: <reason>").
function hasRealHeader(text) {
  for (const needle of ["[GIFISI-HARNESS] Task Type: ", "[GIFISI-HARNESS] skip: "]) {
    let at = text.indexOf(needle);
    while (at !== -1) {
      if (text[at + needle.length] !== "<") return true;
      at = text.indexOf(needle, at + 1);
    }
  }
  return false;
}

function transcriptView(p) {
  const view = { transcriptFound: false, promptFound: false, segmentBytes: 0, headerSeen: false, lastLineShapes: [] };
  if (!p.transcript_path || !existsSync(p.transcript_path)) return view;
  const text = readFileSync(p.transcript_path, "utf8");
  view.transcriptFound = true;
  const snippet = String(p.prompt ?? "").slice(0, 60);
  const start = snippet ? text.lastIndexOf(snippet) : -1;
  view.promptFound = start !== -1;
  const segment = start === -1 ? "" : text.slice(start);
  view.segmentBytes = segment.length;
  view.headerSeen = hasRealHeader(segment);
  view.lastLineShapes = text.trim().split("\n").slice(-6).map((line) => {
    try { return Object.keys(JSON.parse(line)).slice(0, 6).join(","); } catch { return "non-json"; }
  });
  return view;
}

try {
  const p = JSON.parse(readFileSync(0, "utf8"));
  const event = p.hook_event_name;
  const turn = p.turn_id ?? p.session_id ?? "no-id";
  const row = {
    event, tool: p.tool_name, turnId: p.turn_id ?? null, hasTranscript: Boolean(p.transcript_path),
    keys: Object.keys(p).sort(), command: String(p.tool_input?.command ?? "").slice(0, 80),
  };

  if (event === "UserPromptSubmit") {
    log({ ...row, action: "inject" });
    process.stdout.write("[PROTO] Before any tool call, your first output line must be exactly: [PROTO] header printed\n");
  } else if (event === "PreToolUse" && (mode === "gate" || mode === "real")) {
    const stateFile = path.join(dir, "denied-turns.json");
    const denied = existsSync(stateFile) ? JSON.parse(readFileSync(stateFile, "utf8")) : [];
    const count = denied.filter((t) => t === turn).length;
    const view = mode === "real" ? transcriptView(p) : null;
    const shouldDeny = mode === "gate" ? count === 0 : !view.headerSeen && count < 2;
    if (shouldDeny) {
      writeFileSync(stateFile, JSON.stringify([...denied, turn]));
      log({ ...row, action: "deny", ...(view ?? {}) });
      const reason = mode === "gate"
        ? "[PROTO] blocked: print the line '[PROTO] header printed' as text first, then retry the same command."
        : "[PROTO] blocked: print the [GIFISI-HARNESS] header (or a skip line with a reason) as text first, then retry the same command.";
      process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: reason } }));
    } else {
      log({ ...row, action: "allow", ...(view ?? {}) });
    }
  } else {
    log({ ...row, action: "log-only" });
  }
} catch (error) {
  log({ event: "hook-error", message: String(error?.message ?? error) });
}
