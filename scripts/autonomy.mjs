#!/usr/bin/env node
// What the user agreed, once, that the agent may do without asking, and a log of what it did.
//   node autonomy.mjs grant publish     the user said yes to "publish by yourself once the checks pass"
//   node autonomy.mjs revoke publish    the user took it back
//   node autonomy.mjs status [project]  print the grants and how many actions this project has not reported
//   node autonomy.mjs log "<what>" "<how to undo>" [project]   record an action taken without asking
//   node autonomy.mjs ack [project]     mark this project's logged actions as reported (default: cwd)
// Grants live in <harness home>/autonomy.json; the log in <harness home>/.state/autonomy-log.jsonl.
// The router and the gate read them, so the user never has to see or edit either file.
import { appendFileSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { HARNESS_ROOT, isMain, stateDir } from "./lib/paths.mjs";

export const GRANTS = ["publish"];
const grantsFile = (root) => path.join(root, "autonomy.json");
const logFile = () => path.join(stateDir(), "autonomy-log.jsonl");
const ackFile = () => path.join(stateDir(), "autonomy-ack.json");

function readJson(file, fallback) {
  try {
    const value = JSON.parse(readFileSync(file, "utf8"));
    return value && typeof value === "object" && !Array.isArray(value) ? value : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(file, value) {
  mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`);
  renameSync(tmp, file);
}

export function grants(root = HARNESS_ROOT) {
  const stored = readJson(grantsFile(root), {});
  return Object.fromEntries(GRANTS.map((g) => [g, stored[g] === true]));
}

export function setGrant(name, value, { root = HARNESS_ROOT, now = new Date() } = {}) {
  if (!GRANTS.includes(name)) throw new Error(`unknown grant "${name}"; known: ${GRANTS.join(", ")}`);
  const stored = readJson(grantsFile(root), {});
  writeJson(grantsFile(root), { ...stored, [name]: value, [`${name}At`]: now.toISOString() });
}

export function logAction(what, undo, project = process.cwd(), now = new Date()) {
  if (!what || !undo) throw new Error('log needs "<what>" and "<how to undo>"');
  mkdirSync(stateDir(), { recursive: true });
  appendFileSync(logFile(), `${JSON.stringify({ at: now.toISOString(), project: path.resolve(project), what, undo })}\n`);
}

// One key per project folder; Windows paths compare without case.
const projectKey = (dir) => {
  const resolved = path.resolve(dir);
  return process.platform === "win32" ? resolved.toLowerCase() : resolved;
};

// Actions logged in this project after its last acknowledgement, oldest first. Every agent
// session on the machine shares the log, so an action is reported only where it happened.
export function unreported(project = process.cwd()) {
  const key = projectKey(project);
  const since = readJson(ackFile(), {})[key] ?? "";
  let lines = [];
  try {
    lines = readFileSync(logFile(), "utf8").split("\n").filter(Boolean);
  } catch {
    return [];
  }
  return lines.flatMap((line) => {
    try {
      const entry = JSON.parse(line);
      const mine = typeof entry.project === "string" && projectKey(entry.project) === key;
      return mine && typeof entry.at === "string" && entry.at > since ? [entry] : [];
    } catch {
      return [];
    }
  });
}

export function acknowledge(project = process.cwd(), now = new Date()) {
  const acks = readJson(ackFile(), {});
  writeJson(ackFile(), { ...acks, [projectKey(project)]: now.toISOString() });
}

function main(argv = process.argv.slice(2)) {
  const [command, ...rest] = argv;
  if (command === "grant" || command === "revoke") {
    setGrant(rest[0], command === "grant");
    console.log(`autonomy: ${rest[0]} ${command === "grant" ? "granted" : "revoked"}`);
  } else if (command === "status") {
    console.log(JSON.stringify({ grants: grants(), unreported: unreported(rest[0] ?? process.cwd()).length }, null, 2));
  } else if (command === "log") {
    logAction(rest[0], rest[1], rest[2]);
    console.log("autonomy: logged");
  } else if (command === "ack") {
    acknowledge(rest[0] ?? process.cwd());
    console.log("autonomy: reported actions acknowledged");
  } else {
    console.error("usage: node autonomy.mjs <grant|revoke> publish | status | log \"<what>\" \"<undo>\" [project] | ack");
    return 1;
  }
  return 0;
}

if (isMain(import.meta.url)) {
  try {
    process.exitCode = main();
  } catch (error) {
    console.error(`autonomy: ${error.message}`);
    process.exitCode = 1;
  }
}
