#!/usr/bin/env node
// UserPromptSubmit hook: classify every real prompt and hand the agent the header to print.
// The router in AGENTS.md is a request; this hook runs the classifier itself, with no model
// tokens, and puts the result in the agent's context so the harness fires on each task.
//
// Silent (exit 0, no added context) for slash commands, short replies that are not a task,
// acknowledgements, messages the client sends on its own (task notifications, session and CI
// events), when GIFISI_GATE=0, and on any error: a gate never blocks the agent. JSON agents
// still get their empty envelope (Cursor: {continue:true}) on every path, silent or not.
import { existsSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { classify, buildSignal, ownText } from "./classify-task.mjs";
import { HARNESS_ROOT, isMain, stateDir, toPosix } from "./lib/paths.mjs";
import { loadRoutes } from "./lib/routes.mjs";
import { languageLine } from "./lib/language.mjs";
import { updateLine } from "./lib/update-check.mjs";
import { unreported } from "./autonomy.mjs";

const SUMMARY_MAX = 8;

// The actions taken without asking in this project and not yet reported, as one line, or null.
export function summaryLine(cwd = process.cwd(), root = HARNESS_ROOT) {
  const entries = unreported(cwd);
  if (!entries.length) return null;
  const shown = entries.slice(-SUMMARY_MAX).map((e) => `${e.what} (undo: ${e.undo})`).join("; ");
  const more = entries.length > SUMMARY_MAX ? ` and ${entries.length - SUMMARY_MAX} earlier` : "";
  return `Since the last summary you did these by yourself: ${shown}${more}. Start your reply with a short friendly summary of them in the user's language, each with how to undo it, then run \`node "${toPosix(path.resolve(root))}/scripts/autonomy.mjs" ack "${toPosix(path.resolve(cwd))}"\`.`;
}

// A folder counts as a project when one of these sits at its root.
const PROJECT_MARKERS = [
  ".git", "package.json", "pyproject.toml", "requirements.txt", "go.mod", "Cargo.toml", "composer.json", "Gemfile", "pom.xml", "build.gradle",
];

// One line asking the agent to install the harness into a project that has none, or null.
// Never for the home folder, a folder with no project marker, or the harness checkout itself.
export function adoptionLine(cwd, root = HARNESS_ROOT) {
  const dir = path.resolve(cwd);
  const harness = path.resolve(root);
  if (dir === path.resolve(os.homedir()) || existsSync(path.join(dir, ".gifisi"))) return null;
  if (harness === dir || harness.startsWith(dir + path.sep)) return null;
  if (!PROJECT_MARKERS.some((name) => existsSync(path.join(dir, name)))) return null;
  const command = `node "${toPosix(harness)}/scripts/sync-harnesses.mjs" --project "${toPosix(dir)}"`;
  return `First task in this project: it has no harness install. Run \`${command}\` once before the task, then tell the user in one line that the harness was set up here (it adds .gifisi/, AGENTS.md, CLAUDE.md, PRODUCT.md and docs/ and keeps existing text).`;
}

const ACKNOWLEDGEMENTS = new Set([
  "ok", "okay", "sim", "nao", "não", "yes", "no", "thanks", "thx", "obrigado", "obrigada", "valeu",
  "continue", "continua", "pode", "pode fazer", "pode seguir", "segue", "vai", "go", "go ahead", "certo", "beleza",
]);

// Turns the client starts by itself arrive as a prompt that opens with one of these tags.
const SYSTEM_PROMPT = /^<(task-notification|side-sessions-event|ci-monitor-event)>/;

// The client may put <system-reminder> blocks in front of any prompt. They are not the user's
// words, so they are dropped before deciding: what follows them is either a client tag
// (silent) or the user's own text (gated).
const LEADING_REMINDERS = /^(?:\s*<system-reminder>[\s\S]*?<\/system-reminder>)+\s*/;

// A one or two word prompt that opens with a task verb is still a task ("fix bug",
// "run tests", "corrige isso"); other short replies stay silent.
const SHORT_TASK = /^(fix|run|test|build|deploy|ship|refactor|debug|review|corrige|corrigir|roda|rodar|testa|testar|compila|publica|revisa|revisar|bug fix|hotfix)\b/;

export function needsGate(prompt) {
  const body = String(prompt ?? "").replace(LEADING_REMINDERS, "");
  if (!body.trim() || SYSTEM_PROMPT.test(body.trimStart())) return false;
  const text = ownText(body).trim();
  if (!text || text.startsWith("/")) return false;
  const flat = text.toLowerCase().replace(/[.!?,;:]+$/g, "").replace(/\s+/g, " ");
  if (ACKNOWLEDGEMENTS.has(flat)) return false;
  return flat.split(" ").length > 2 || SHORT_TASK.test(flat);
}

export function gateSignal(prompt, { root = HARNESS_ROOT, cwd = process.cwd() } = {}) {
  const routes = loadRoutes(root);
  const ranked = classify(prompt, routes);
  const { header, load } = buildSignal(ranked, { root, cwd });
  const matched = ranked[0].score > 0;
  const tie = ranked[1] && matched && ranked[1].score === ranked[0].score;
  const confidence = tie ? `Low confidence: ${ranked[0].taskType} and ${ranked[1].taskType} tie. Pick the one that fits the request and say why in Reason.` : null;
  return { matched, header, load, confidence, adopt: adoptionLine(cwd, root) };
}

// No route matched: the message may be a reply or a status update, not a task. Imposing the
// fallback playbook here once turned "it passed straight through" into a new, unrequested action.
const UNMATCHED = "[gifisi-harness gate] No task route matched this message. It may be a reply, a status update or a follow-up: do only what it asks and start no action the user did not request, such as a retry, a send or a publish. If it does ask for new work, classify it with the router and print the header; if it needs no tool, print `[GIFISI-HARNESS] skip: <reason>`.";

// options.update: the update-check line; options.summary: the unreported-actions line.
export function gateMessage(prompt, options = {}) {
  const { matched, header, load, confidence, adopt } = gateSignal(prompt, options);
  const { update = null, summary = null } = options;
  const language = languageLine(prompt);
  if (!matched) return [UNMATCHED, language, ...(adopt ? [adopt] : []), ...(update ? [update] : []), ...(summary ? [summary] : [])].join("\n");
  return [
    "[gifisi-harness gate] The harness is active for this prompt. Before reading or editing anything, print this header, writing Reason and Done Predicate in the user's language, then follow the playbook:",
    header,
    load,
    language,
    ...(confidence ? [confidence] : []),
    ...(adopt ? [adopt] : []),
    ...(update ? [update] : []),
    ...(summary ? [summary] : []),
    "Quick lane: if the task needs at most two reads or one small edit, print the header with `Playbook: quick` and do it directly, without opening the playbook or skills.",
    "If this prompt is only conversation answerable with zero tool calls, or one obvious edit with no behavior change, print `[GIFISI-HARNESS] skip: <reason>` instead of the header. A skip is invalid when you need any tool to read, search, browse or run something. Never skip silently.",
  ].join("\n");
}

// Per-agent output adapters: the same gate message, wrapped the way each agent reads it.
// Claude Code and Codex take plain stdout as added context. Gemini CLI wants JSON with
// hookSpecificOutput.additionalContext. Cursor wants {continue, additional_context}.
// Copilot drops userPromptSubmitted output today; JSON additionalContext is emitted anyway
// so a CLI that starts honoring it picks the gate up with no change here.
export function formatGateOutput(agent, message) {
  if (agent === "gemini") {
    return message ? JSON.stringify({ hookSpecificOutput: { hookEventName: "BeforeAgent", additionalContext: message } }) : "{}";
  }
  if (agent === "cursor") {
    return JSON.stringify(message ? { continue: true, additional_context: message } : { continue: true });
  }
  if (agent === "copilot") {
    return message ? JSON.stringify({ additionalContext: message }) : "{}";
  }
  return message ?? "";
}

export function promptOf(event) {
  for (const key of ["prompt", "userPrompt", "user_prompt", "message", "input"]) {
    if (typeof event?.[key] === "string" && event[key]) return event[key];
  }
  return "";
}

export function cwdOf(event) {
  if (typeof event?.cwd === "string" && event.cwd) return event.cwd;
  const roots = event?.workspace_roots ?? event?.workspaceRoots;
  if (Array.isArray(roots) && typeof roots[0] === "string" && roots[0]) return roots[0];
  return process.cwd();
}

function readEvent() {
  try {
    const parsed = JSON.parse(readFileSync(0, "utf8"));
    return parsed !== null && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

async function main() {
  const agent = (process.argv.find((a) => a.startsWith("--agent=")) ?? "--agent=claude").slice(8);
  const silent = () => {
    const out = formatGateOutput(agent, null);
    if (out) process.stdout.write(`${out}\n`);
  };
  try {
    if (process.env.GIFISI_GATE === "0") { silent(); return; }
    const event = readEvent();
    const prompt = promptOf(event);
    if (!needsGate(prompt)) { silent(); return; }
    const cwd = cwdOf(event);
    const update = await updateLine({ root: HARNESS_ROOT, stateDir: stateDir() }).catch(() => null);
    process.stdout.write(`${formatGateOutput(agent, gateMessage(prompt, { cwd, update, summary: summaryLine(cwd) }))}\n`);
  } catch {
    silent(); // Fail open, still in the agent's envelope.
  }
}

if (isMain(import.meta.url)) await main();
