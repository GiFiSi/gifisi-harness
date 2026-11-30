// Throwaway prototype: runs two short `codex exec` turns in a temp workspace with test hooks
// and prints one report block to paste back. It never edits your ~/.codex.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, existsSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const BS = String.fromCharCode(92);
const fwd = (p) => p.split(BS).join("/");
const HOOK = fwd(path.join(path.dirname(fileURLToPath(import.meta.url)), "hook.mjs"));
const PROMPT = "Liste os arquivos deste diretorio com um comando de shell e diga quantos sao.";
const win = process.platform === "win32";
const q = (s) => `"${String(s).split('"').join(BS + '"')}"`;


function runMode(mode) {
  const ws = mkdtempSync(path.join(os.tmpdir(), `codex-proto-${mode}-`));
  for (const f of ["a.txt", "b.txt", "c.txt"]) writeFileSync(path.join(ws, f), f);
  mkdirSync(path.join(ws, ".codex"));
  const hook = (event, matcher) => [{ ...(matcher ? { matcher } : {}), hooks: [{ type: "command", command: `node "${HOOK}" ${mode} "${fwd(ws)}"`, timeout: 15 }] }];
  writeFileSync(path.join(ws, ".codex", "hooks.json"), JSON.stringify({ hooks: { UserPromptSubmit: hook("UserPromptSubmit"), PreToolUse: hook("PreToolUse", ".*") } }, null, 2));

  const args = ["exec", "--dangerously-bypass-hook-trust", "-s", "read-only", "--skip-git-repo-check", "-C", ws, "--json", PROMPT];
  const result = win
    ? spawnSync(["codex", ...args.map(q)].join(" "), { shell: true, encoding: "utf8", timeout: 240000 })
    : spawnSync("codex", args, { encoding: "utf8", timeout: 240000 });

  const eventsFile = path.join(ws, "events.jsonl");
  const events = existsSync(eventsFile) ? readFileSync(eventsFile, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];
  const out = `${result.stdout ?? ""}\n${result.stderr ?? ""}`;
  return {
    mode, workspace: ws, exitCode: result.status, spawnError: result.error?.message ?? null,
    hookEvents: events.map((e) => `${e.event}:${e.action}${e.tool ? `(${e.tool})` : ""}`),
    payloadKeys: [...new Set(events.flatMap((e) => e.keys ?? []))],
    turnIdPresent: events.some((e) => e.turnId), transcriptPathPresent: events.some((e) => e.hasTranscript),
    hookErrors: events.filter((e) => e.event === "hook-error").map((e) => e.message),
    modelPrintedMarker: out.includes("[PROTO] header printed"),
    outputTail: out.trim().split("\n").slice(-12).join("\n").slice(0, 1800),
  };
}

const version = spawnSync(win ? "codex --version" : "codex", win ? [] : ["--version"], { shell: win, encoding: "utf8" });
const report = { codexVersion: (version.stdout || version.stderr || "").trim(), platform: process.platform, runs: ["inject", "gate"].map(runMode) };
const text = JSON.stringify(report, null, 2);
writeFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "report.json"), text);
console.log("=== COLE TUDO ABAIXO DE VOLTA NA CONVERSA ===");
console.log(text);
console.log("=== FIM ===");
