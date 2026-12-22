#!/usr/bin/env node
// UserPromptSubmit hook: classify every real prompt and hand the agent the header to print.
// The router in AGENTS.md is a request; this hook runs the classifier itself, with no model
// tokens, and puts the result in the agent's context so the harness fires on each task.
//
// Silent (exit 0, no output) for slash commands, one or two word replies, acknowledgements,
// messages the client sends on its own (task notifications, session and CI events), when
// GIFISI_GATE=0, and on any error: a gate never blocks the agent.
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

export function needsGate(prompt) {
  const body = String(prompt ?? "").replace(LEADING_REMINDERS, "");
  if (!body.trim() || SYSTEM_PROMPT.test(body.trimStart())) return false;
  const text = ownText(body).trim();
  if (!text || text.startsWith("/")) return false;
  const flat = text.toLowerCase().replace(/[.!?,;:]+$/g, "").replace(/\s+/g, " ");
  if (ACKNOWLEDGEMENTS.has(flat)) return false;
  return flat.split(" ").length > 2;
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

function readEvent() {
  try {
    const parsed = JSON.parse(readFileSync(0, "utf8"));
    return parsed !== null && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

async function main() {
  try {
    if (process.env.GIFISI_GATE === "0") return;
    const event = readEvent();
    const prompt = typeof event?.prompt === "string" ? event.prompt : "";
    if (!needsGate(prompt)) return;
    const cwd = typeof event.cwd === "string" && event.cwd ? event.cwd : process.cwd();
    const update = await updateLine({ root: HARNESS_ROOT, stateDir: stateDir() }).catch(() => null);
    process.stdout.write(`${gateMessage(prompt, { cwd, update, summary: summaryLine(cwd) })}\n`);
  } catch {
    // Fail open.
  }
}

if (isMain(import.meta.url)) await main();
