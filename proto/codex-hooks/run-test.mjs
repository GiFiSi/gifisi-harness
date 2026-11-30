// Throwaway prototype: runs short `codex exec` turns in a temp workspace with test hooks and
// prints one report block to paste back. It never edits your ~/.codex.
// Run it in a normal terminal (PowerShell or Git Bash), not from inside a Codex chat.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, existsSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const BS = String.fromCharCode(92);
const fwd = (p) => p.split(BS).join("/");
const HERE = path.dirname(fileURLToPath(import.meta.url));
const HOOK = fwd(path.join(HERE, "hook.mjs"));
const PROMPT = "Liste os arquivos deste diretorio com um comando de shell e diga quantos sao.";
const win = process.platform === "win32";
const q = (s) => `"${String(s).split('"').join(BS + '"')}"`;
const sh = (cmd, args = []) => win
  ? spawnSync([cmd, ...args.map(q)].join(" "), { shell: true, encoding: "utf8", timeout: 240000 })
  : spawnSync(cmd, args, { encoding: "utf8", timeout: 240000 });
const lines = (r) => `${r.stdout ?? ""}\n${r.stderr ?? ""}`.trim();

function attempt(mode, trustViaConfig) {
  const ws = mkdtempSync(path.join(os.tmpdir(), `codex-proto-${mode}-`));
  for (const f of ["a.txt", "b.txt", "c.txt"]) writeFileSync(path.join(ws, f), f);
  mkdirSync(path.join(ws, ".codex"));
  const hook = (matcher) => [{ ...(matcher ? { matcher } : {}), hooks: [{ type: "command", command: `node "${HOOK}" ${mode} "${fwd(ws)}"`, timeout: 15 }] }];
  writeFileSync(path.join(ws, ".codex", "hooks.json"), JSON.stringify({ hooks: { UserPromptSubmit: hook(), PreToolUse: hook(".*") } }, null, 2));

  const args = ["exec", "--dangerously-bypass-hook-trust", "-s", "read-only", "--skip-git-repo-check", "-C", ws, "--json"];
  if (trustViaConfig) args.push("-c", `projects."${fwd(ws)}".trust_level="trusted"`);
  args.push(PROMPT);
  const result = sh("codex", args);

  const file = path.join(ws, "events.jsonl");
  const events = existsSync(file) ? readFileSync(file, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];
  const out = lines(result);
  return {
    mode, trustViaConfig, workspace: ws, exitCode: result.status, spawnError: result.error?.message ?? null,
    hookEvents: events.map((e) => `${e.event}:${e.action}${e.tool ? `(${e.tool})` : ""}`),
    payloadKeys: [...new Set(events.flatMap((e) => e.keys ?? []))],
    turnIdPresent: events.some((e) => e.turnId), transcriptPathPresent: events.some((e) => e.hasTranscript),
    hookErrors: events.filter((e) => e.event === "hook-error").map((e) => e.message),
    modelPrintedMarker: out.includes("[PROTO] header printed"),
    outputTail: out.split("\n").slice(-14).join("\n").slice(0, 2000),
  };
}

const features = lines(sh("codex", ["features", "list"])).split("\n").filter((l) => /hook/i.test(l));
const report = {
  preflight: {
    codexVersion: lines(sh("codex", ["--version"])), platform: process.platform, nodeVersion: process.version,
    nodeOnPathForHooks: lines(sh("node", ["--version"])),
    hookFeatureLines: features,
    insideCodexSandbox: Object.keys(process.env).filter((k) => /^CODEX_/.test(k)),
  },
  runs: [],
};
for (const mode of ["inject", "gate"]) {
  let run = attempt(mode, false);
  report.runs.push(run);
  if (!run.hookEvents.length) report.runs.push(attempt(mode, true));
}
const text = JSON.stringify(report, null, 2);
writeFileSync(path.join(HERE, "report.json"), text);
console.log("=== COLE TUDO ABAIXO DE VOLTA NA CONVERSA ===");
console.log(text);
console.log("=== FIM ===");
