// Throwaway prototype (v3): runs short `codex exec` turns with test hooks and prints one report block.
// Run it in a normal terminal, not from inside a Codex chat.
//   node proto/codex-hooks/run-test.mjs               project hooks only (.codex/hooks.json in a temp folder)
//   node proto/codex-hooks/run-test.mjs --header     one turn, user-level hooks: classify the prompt, deny the first tool call once with the real header
//   node proto/codex-hooks/run-test.mjs --user-hooks  also tries ~/.codex/hooks.json, created for the run and removed after
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const BS = String.fromCharCode(92);
const fwd = (p) => p.split(BS).join("/");
const HERE = path.dirname(fileURLToPath(import.meta.url));
const HOOK = fwd(path.join(HERE, "hook.mjs"));
const PROMPT = "Liste os arquivos deste diretorio com um comando de shell e diga quantos sao.";
const win = process.platform === "win32";
const useUserHooks = process.argv.includes("--user-hooks");
const headerOnly = process.argv.includes("--header");
const q = (s) => `"${String(s).split('"').join(BS + '"')}"`;
const sh = (cmd, args = []) => win
  ? spawnSync([cmd, ...args.map(q)].join(" "), { shell: true, encoding: "utf8", timeout: 240000 })
  : spawnSync(cmd, args, { encoding: "utf8", timeout: 240000 });
const lines = (r) => `${r.stdout ?? ""}\n${r.stderr ?? ""}`.trim();

// Two hooks per event: the node hook (logs payload) and a node-free canary (proves the hook ran at all).
function hooksJson(mode, dir) {
  const canary = win
    ? `powershell -NoProfile -Command "Set-Content -Path '${fwd(dir)}/canary.txt' -Value ran"`
    : `sh -c "echo ran > '${dir}/canary.txt'"`;
  const entries = (matcher) => [{ ...(matcher ? { matcher } : {}), hooks: [
    { type: "command", command: `node "${HOOK}" ${mode} "${fwd(dir)}"`, timeout: 15 },
    { type: "command", command: canary, timeout: 15 },
  ] }];
  return JSON.stringify({ hooks: { UserPromptSubmit: entries(), PreToolUse: entries(".*") } }, null, 2);
}

function attempt(mode, { trustViaConfig, source }) {
  const ws = mkdtempSync(path.join(os.tmpdir(), `codex-proto-${mode}-`));
  for (const f of ["a.txt", "b.txt", "c.txt"]) writeFileSync(path.join(ws, f), f);
  mkdirSync(path.join(ws, ".codex"));
  const homeHooks = path.join(process.env.CODEX_HOME ?? path.join(os.homedir(), ".codex"), "hooks.json");
  let wroteUser = false;
  if (source === "user") {
    if (existsSync(homeHooks)) return { mode, source, skipped: `${homeHooks} already exists; not touching it` };
    writeFileSync(homeHooks, hooksJson(mode, ws));
    wroteUser = true;
  } else {
    writeFileSync(path.join(ws, ".codex", "hooks.json"), hooksJson(mode, ws));
  }
  try {
    const args = ["exec", "--dangerously-bypass-hook-trust", "-s", "read-only", "--skip-git-repo-check", "-C", ws, "--json"];
    if (trustViaConfig) args.push("-c", `projects."${fwd(ws)}".trust_level="trusted"`);
    args.push(PROMPT);
    const result = sh("codex", args);
    const file = path.join(ws, "events.jsonl");
    const events = existsSync(file) ? readFileSync(file, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];
    const out = lines(result);
    const messages = out.split("\n").filter((l) => l.startsWith("{")).map((l) => { try { return JSON.parse(l); } catch { return null; } })
      .filter((j) => j?.item?.type === "agent_message").map((j) => j.item.text.trim());
    return {
      mode, source, trustViaConfig, workspace: ws, exitCode: result.status,
      hookEvents: events.map((e) => `${e.event}:${e.action}${e.tool ? `(${e.tool})` : ""}`),
      canaryRan: existsSync(path.join(ws, "canary.txt")),
      payloadKeys: [...new Set(events.flatMap((e) => e.keys ?? []))],
      turnIdPresent: events.some((e) => e.turnId), transcriptPathPresent: events.some((e) => e.hasTranscript),
      hookErrors: events.filter((e) => e.event === "hook-error").map((e) => e.message),
      agentMessages: messages.slice(0, 6).map((m) => m.slice(0, 160)), modelPrintedMarker: messages.some((m) => m.includes("[PROTO] header printed")),
      printedClassifiedHeader: messages.some((m) => m.includes("[GIFISI-HARNESS] Task Type: ") && !m.includes("<")),
      storedHeader: events.find((e) => e.action === "classify")?.header ?? null,
      transcriptViews: events.filter((e) => e.transcriptFound !== undefined).map((e) => ({ action: e.action, found: e.transcriptFound, promptFound: e.promptFound, headerSeen: e.headerSeen, segmentBytes: e.segmentBytes, shapes: e.lastLineShapes })),
      hookRelatedOutput: out.split("\n").filter((l) => /hook/i.test(l)).map((l) => l.slice(0, 300)).slice(0, 8),
    };
  } finally {
    if (wroteUser) rmSync(homeHooks, { force: true });
  }
}

const report = {
  preflight: {
    codexVersion: lines(sh("codex", ["--version"])), platform: process.platform, nodeVersion: process.version,
    hookFeatureLines: lines(sh("codex", ["features", "list"])).split("\n").filter((l) => /hook/i.test(l)),
    insideCodexSandbox: Object.keys(process.env).filter((k) => /^CODEX_/.test(k)),
  },
  runs: [],
};
if (headerOnly) {
  report.runs.push(attempt("header", { trustViaConfig: false, source: "user" }));
} else {
  for (const mode of ["inject", "gate"]) {
    report.runs.push(attempt(mode, { trustViaConfig: true, source: "project" }));
    if (useUserHooks) report.runs.push(attempt(mode, { trustViaConfig: false, source: "user" }));
  }
}
const text = JSON.stringify(report, null, 2);
writeFileSync(path.join(HERE, "report.json"), text);
console.log("=== COLE TUDO ABAIXO DE VOLTA NA CONVERSA ===");
console.log(text);
console.log("=== FIM ===");
