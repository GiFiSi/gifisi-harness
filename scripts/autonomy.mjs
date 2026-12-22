#!/usr/bin/env node
// What the user agreed, once, that the agent may do without asking, and a log of what it did.
//   node autonomy.mjs grant publish     the user said yes to "publish by yourself once the checks pass"
//   node autonomy.mjs revoke publish    the user took it back
//   node autonomy.mjs status [project]  print the grants and how many actions this project has not reported
//   node autonomy.mjs log "<what>" "<how to undo>" [project]   record an action taken without asking
//   node autonomy.mjs publish <pr> [project]  merge a PR only after its checks pass (needs the grant)
//   node autonomy.mjs ack [project]     mark this project's logged actions as reported (default: cwd)
// Grants live in <harness home>/autonomy.json; the log in <harness home>/.state/autonomy-log.jsonl.
// The router and the gate read them, so the user never has to see or edit either file.
import { spawnSync } from "./lib/proc.mjs";
import { appendFileSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { HARNESS_ROOT, isMain, stateDir } from "./lib/paths.mjs";
import { hasProofSinceLastShip } from "./log-decision.mjs";
import { scanRepo } from "./privacy-check.mjs";
import { runGit, tagRestorePoint } from "./restore.mjs";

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

const ghExec = (args) => {
  const r = spawnSync("gh", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  return { status: r.status ?? 1, out: `${r.stdout ?? ""}${r.stderr ?? ""}`.trim() };
};

// The only way to merge without asking: needs the grant, waits for the PR's checks, refuses when
// there are none or one fails, then merges and logs how to undo it. `gh pr merge --auto` is not
// used because it merges at once when the repository requires no checks.
// Tag the main line as it was just before the merge, so "undo the last publish" is one restore.
function restorePointBefore(pr, project, gh, git) {
  let view = {};
  try {
    view = JSON.parse(gh(["pr", "view", String(pr), "--json", "mergeCommit,baseRefName"]).out) ?? {};
  } catch {
    view = {};
  }
  const oid = view.mergeCommit?.oid;
  if (!oid) return { ok: false, message: "merge commit unknown" };
  git(project, ["fetch", "--quiet", "origin"]);
  const point = tagRestorePoint(project, `before PR ${pr}`, { ref: `${oid}^1`, branch: view.baseRefName ?? null, git });
  if (point.ok) git(project, ["push", "--quiet", "origin", `refs/tags/${point.tag}`]);
  return { ...point, branch: view.baseRefName ?? "the base branch" };
}

const restoreUndo = (root, project, point) =>
  `on ${point.branch}, up to date and with pending changes committed, run node "${path.join(root, "scripts", "restore.mjs")}" to ${point.tag} "${project}", then publish that restore commit like any change`;

// What a PR would publish must carry no personal paths, private IPs, e-mails or private terms.
// Scans the PR's head commit (fetched first); falls back to the checked-out HEAD when it is unknown.
function privacyFindings(pr, project, gh, git) {
  let rev = "HEAD";
  try {
    const oid = JSON.parse(gh(["pr", "view", String(pr), "--json", "headRefOid"]).out)?.headRefOid;
    if (oid) {
      git(project, ["fetch", "--quiet", "origin"]);
      rev = oid;
    }
  } catch {
    rev = "HEAD";
  }
  try {
    return scanRepo({ root: project, rev });
  } catch (error) {
    return [{ file: "(scan)", kind: "scan error", value: String(error.message).split("\n")[0], fix: "fix the repository state so the privacy check can read it" }];
  }
}

export function publish(pr, { project = process.cwd(), root = HARNESS_ROOT, gh = ghExec, git = runGit, privacy = privacyFindings } = {}) {
  if (!grants(root).publish) return { ok: false, message: "no publish grant: ask the user once before merging" };
  if (!hasProofSinceLastShip(path.join(project, ".gifisi", "decisions.tsv"))) {
    return { ok: false, message: "no recorded proof: log the check you ran with phase verify and result pass (log-decision.mjs) before publishing" };
  }
  const leaks = privacy(pr, project, gh, git);
  if (leaks.length > 0) {
    const shown = leaks.slice(0, 5).map((f) => `${f.file}: ${f.kind} "${f.value}" (${f.fix})`).join("; ");
    return { ok: false, message: `PR ${pr} not merged: privacy check found ${leaks.length} personal or infrastructure detail(s): ${shown}. Remove them, push, and run publish again` };
  }
  const watch = gh(["pr", "checks", String(pr), "--watch", "--fail-fast", "--interval", "20"]);
  const list = gh(["pr", "checks", String(pr), "--json", "name,bucket"]);
  let checks = [];
  try {
    checks = JSON.parse(list.out);
  } catch {
    checks = [];
  }
  if (!Array.isArray(checks) || checks.length === 0) {
    return { ok: false, message: `PR ${pr} has no checks, so nothing proves it works; leave it open and mention it in the summary` };
  }
  const failed = checks.filter((c) => c.bucket !== "pass" && c.bucket !== "skipping").map((c) => c.name);
  if (watch.status !== 0 || failed.length) {
    return { ok: false, message: `PR ${pr} not merged; checks not passing: ${failed.join(", ") || watch.out.split("\n").at(-1)}` };
  }
  const merge = gh(["pr", "merge", String(pr), "--merge"]);
  if (merge.status !== 0) return { ok: false, message: `merge of PR ${pr} failed: ${merge.out.split("\n").at(-1)}` };
  const point = restorePointBefore(pr, project, gh, git);
  const undo = point.ok ? restoreUndo(root, project, point) : `revert the merge of PR ${pr}`;
  logAction(`Merged PR ${pr} after ${checks.length} passing checks`, undo, project);
  spawnSync(process.execPath, [path.join(root, "scripts", "log-decision.mjs"), "ship", `merge PR ${pr}`, "publish grant and passing checks", `gh pr checks ${pr}`, "pass"], { cwd: project, stdio: "ignore" });
  return { ok: true, tag: point.tag, message: `PR ${pr} merged after ${checks.length} passing checks; ${point.ok ? `restore point ${point.tag}` : `no restore point (${point.message})`}` };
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
  } else if (command === "publish") {
    const result = publish(rest[0], { project: rest[1] ?? process.cwd() });
    console.log(`autonomy: ${result.message}`);
    return result.ok ? 0 : 1;
  } else if (command === "ack") {
    acknowledge(rest[0] ?? process.cwd());
    console.log("autonomy: reported actions acknowledged");
  } else {
    console.error("usage: node autonomy.mjs <grant|revoke> publish | status | log \"<what>\" \"<undo>\" [project] | publish <pr> [project] | ack [project]");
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
