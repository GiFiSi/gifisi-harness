#!/usr/bin/env node
// Classify a task prompt against the harness routes and print the task-start signal header.
// Usage: node scripts/classify-task.mjs "<prompt>" [--json] [--top N]
// Reads routes, manifest and playbooks from the harness home this script runs from,
// so an installed copy under <project>/.gifisi/scripts/ reads the routes under <project>/.gifisi/.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { parseFrontmatter, sections } from "./lib/frontmatter.mjs";
import { CORE, HARNESS_ROOT, isMain, toPosix } from "./lib/paths.mjs";
import { loadRoutes } from "./lib/routes.mjs";
import { playbookPath, playbookTitle, skillPath } from "./lib/packs.mjs";

const USAGE = 'Usage: node scripts/classify-task.mjs "<prompt>" [--json] [--top N]';

const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const wordCount = (signal) => signal.trim().split(/\s+/).length;

function normalize(prompt) {
  return String(prompt ?? "").toLowerCase().replace(/[‘’]/g, "'").replace(/\s+/g, " ").trim();
}

// Index of the first match of a signal that is not glued to other letters or digits on either side; -1 if none.
// A "*" inside a word matches any letters at that spot, so "troc*" covers trocar, troque and troca
// without listing each inflection. The match still has to start and end on a word boundary.
function signalPattern(signal) {
  const body = signal.toLowerCase().split("*").map(escapeRegex).join("[\\p{L}]*");
  return new RegExp("(?<![\\p{L}\\p{N}])" + body + "(?![\\p{L}\\p{N}])", "u");
}

function matchIndex(text, signal) {
  const pattern = signalPattern(signal);
  const found = pattern.exec(text);
  return found ? found.index : -1;
}

// Score every route: each matched signal adds its word count, so phrases outrank single words.
// Ranking is score descending; among equal scores the route whose earliest matched signal occurs
// first in the prompt wins (a leading verb such as "add" or "fix"), then file order.
// With no match the fallback route leads with score 0.
// The user's own words: markdown quote lines ("> ..."), HTML comments, image references and the
// client's <system-reminder> blocks are replies, markers, attachments and app notes, not the
// request. If nothing else is left, keep the whole text.
export function ownText(prompt) {
  const text = String(prompt ?? "");
  const own = text
    .replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/\[Image:[^\]]*\]/g, " ")
    .split(/\r?\n/)
    .filter((line) => !/^\s*>/.test(line))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return own || text;
}

// One weak word in a long message is not a request for that route: on 2026-12-02 a 150-word design
// note went to Bug fix only because it said "erro" once. Above this many words of the user's own
// text, a lone single-word hit with no other route hit counts as no match. Measured as design KD
// in .gifisi/evals/routing/RESULTS.md.
export const LONG_MESSAGE = 40;

export function classify(prompt, routesData) {
  const text = normalize(ownText(prompt));
  const scored = routesData.routes.map((route, order) => {
    const hits = route.signals.map((signal) => [signal, matchIndex(text, signal)]).filter(([, index]) => index >= 0);
    const matched = hits.map(([signal]) => signal);
    const score = matched.reduce((sum, signal) => sum + wordCount(signal), 0);
    const first = hits.length ? Math.min(...hits.map(([, index]) => index)) : Infinity;
    return { id: route.id, taskType: route.taskType, playbook: route.playbook, skills: [...route.skills], score, matched, first, order };
  });
  const hits = scored.filter((entry) => entry.score > 0);
  if (text.split(" ").length > LONG_MESSAGE && hits.length === 1 && hits[0].score === 1) {
    Object.assign(hits[0], { score: 0, matched: [], first: Infinity });
  }
  scored.sort((a, b) => b.score - a.score || a.first - b.first || a.order - b.order);
  if (scored[0].score === 0) {
    const index = scored.findIndex((entry) => entry.id === routesData.fallback);
    if (index > 0) scored.unshift(scored.splice(index, 1)[0]);
  }
  return scored.map(({ order, first, ...entry }) => entry);
}

// First sentence of the first prose paragraph under "## Done Predicate".
export function donePredicateOf(playbookText) {
  const { body } = parseFrontmatter(playbookText);
  const section = sections(body).get("Done Predicate");
  if (!section) return null;
  const paragraphs = section.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  const prose = paragraphs.find((p) => !p.startsWith("```") && !/^[-*]\s/.test(p) && !p.startsWith("#"));
  if (!prose) return null;
  const flat = prose.replace(/\s*\n\s*/g, " ");
  const sentence = /^(.+?[.!?])(?=\s|$)/.exec(flat);
  return sentence ? sentence[1] : flat;
}

function readJson(root, rel) {
  return JSON.parse(readFileSync(path.join(root, rel), "utf8"));
}

// Prefix that turns a harness-home path into one usable from the current directory.
export function homePrefix(root = HARNESS_ROOT, cwd = process.cwd()) {
  const relative = path.relative(cwd, root);
  if (!relative) return "";
  if (relative.startsWith("..") || path.isAbsolute(relative)) return `${toPosix(root).replace(/\/$/, "")}/`;
  return `${toPosix(relative)}/`;
}

export function buildSignal(ranked, { root = HARNESS_ROOT, cwd = process.cwd() } = {}) {
  const manifest = readJson(root, `${CORE}/harness/manifest.json`);
  const top = ranked[0];
  const runnerUp = ranked.slice(1).find((entry) => entry.score > 0);
  const title = playbookTitle(root, top.playbook, manifest);
  const playbookFile = path.join(root, playbookPath(top.playbook));
  const predicate = existsSync(playbookFile) ? donePredicateOf(readFileSync(playbookFile, "utf8")) : null;
  const reasonMatch = top.score > 0
    ? `matched ${top.matched.map((s) => `"${s}"`).join(", ")} (score ${top.score})`
    : "no signal matched (score 0); using the fallback route";
  const reasonRunner = runnerUp ? `runner-up: ${runnerUp.taskType} (score ${runnerUp.score})` : "runner-up: none (score 0)";
  const home = homePrefix(root, cwd);
  const header = [
    `[GIFISI-HARNESS] Task Type: ${top.taskType} | Playbook: ${title}`,
    `Reason: ${reasonMatch}; ${reasonRunner}`,
    `Done Predicate: ${predicate ?? `see ## Done Predicate in ${home}${playbookPath(top.playbook)}`}`,
  ].join("\n");
  const skills = top.skills.map((skill) => `${home}${skillPath(skill)}`);
  const load = `Load: ${home}${playbookPath(top.playbook)}; skills: ${skills.length ? skills.join(", ") : "none"}`;
  return { header, load, title };
}

export function parseArgs(argv) {
  const options = { json: false, top: null, prompt: [] };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--json") options.json = true;
    else if (arg === "--top") {
      const value = Number(argv[++i]);
      if (!Number.isInteger(value) || value < 1) throw new Error("--top needs a positive integer");
      options.top = value;
    } else if (arg === "-h" || arg === "--help") options.help = true;
    else options.prompt.push(arg);
  }
  options.prompt = options.prompt.join(" ").trim();
  return options;
}

function main() {
  let options;
  try {
    options = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(`classify-task: ${error.message}\n${USAGE}`);
    process.exit(2);
  }
  if (options.help) { console.log(USAGE); return; }
  if (!options.prompt) { console.error(`classify-task: a prompt is required\n${USAGE}`); process.exit(2); }
  const routesData = loadRoutes(HARNESS_ROOT);
  const ranked = classify(options.prompt, routesData);
  const { header, load } = buildSignal(ranked);
  const limit = options.top ?? (options.json ? 3 : 0);
  if (options.json) {
    console.log(JSON.stringify({ ranked: ranked.slice(0, limit), header, load }, null, 2));
    return;
  }
  console.log(header);
  console.log(load);
  if (limit) {
    console.log("\nRanking:");
    ranked.slice(0, limit).forEach((entry, i) => {
      const why = entry.matched.length ? entry.matched.join(", ") : "no match";
      console.log(`  ${i + 1}. ${entry.taskType} -> ${entry.playbook} (score ${entry.score}): ${why}`);
    });
  }
}

if (isMain(import.meta.url)) main();
