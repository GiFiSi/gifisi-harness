#!/usr/bin/env node
// Keep a global install current without anyone remembering to update it.
//   node auto-update.mjs run       pull the source checkout (fast-forward only) and reinstall
//   node auto-update.mjs enable    run "run" once a day (Windows Task Scheduler, or cron elsewhere)
//   node auto-update.mjs disable   remove that daily task
//   node auto-update.mjs status    show the source, the installed commit and whether the task exists
// Run it from the installed copy (<home>/.gifisi-harness/scripts/). It reads source.json, which the
// global install writes, and reinstalls with the same flags (--hooks when the install had them).
import { execFileSync, spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { HARNESS_ROOT, isMain, stateDir, toPosix } from "./lib/paths.mjs";
import { SOURCE_FILE } from "./lib/update-check.mjs";

export const TASK_NAME = process.env.GIFISI_TASK_NAME || "gifisi-harness-update";
const CRON_MARK = "# gifisi-harness-update";

const defaultExec = (cmd, args, input) => {
  const result = spawnSync(cmd, args, { encoding: "utf8", input, stdio: [input === undefined ? "ignore" : "pipe", "pipe", "pipe"] });
  return { status: result.status ?? 1, out: `${result.stdout ?? ""}${result.stderr ?? ""}`.trim() };
};

export function readSource(root = HARNESS_ROOT) {
  try {
    const source = JSON.parse(readFileSync(path.join(root, SOURCE_FILE), "utf8"));
    return source?.source ? source : null;
  } catch {
    return null;
  }
}

function log(line) {
  try {
    mkdirSync(stateDir(), { recursive: true });
    appendFileSync(path.join(stateDir(), "auto-update.log"), `${new Date().toISOString()} ${line}\n`);
  } catch {
    // Logging never stops an update.
  }
}

// Pull and reinstall. Returns { ok, message }.
export function runUpdate({ root = HARNESS_ROOT, exec = defaultExec } = {}) {
  const source = readSource(root);
  if (!source) return { ok: false, message: `no ${SOURCE_FILE} in ${toPosix(root)}; reinstall with install.sh --global` };
  if (!existsSync(path.join(source.source, "scripts", "sync-harnesses.mjs"))) {
    return { ok: false, message: `source checkout not found at ${source.source}` };
  }
  const pull = exec("git", ["-C", source.source, "pull", "--ff-only", "--quiet"]);
  if (pull.status !== 0) return { ok: false, message: `git pull failed: ${pull.out}` };
  const home = path.dirname(path.resolve(root));
  const install = exec(process.execPath, [
    path.join(source.source, "scripts", "sync-harnesses.mjs"), "--global", "--home", home, ...(source.hooks ? ["--hooks"] : []), ...(source.codexHooks ? ["--codex-hooks"] : []),
  ]);
  if (install.status !== 0) return { ok: false, message: `install failed: ${install.out}` };
  return { ok: true, message: install.out.split("\n").at(-1) };
}

function taskCommand(root) {
  return { node: process.execPath, script: path.join(root, "scripts", "auto-update.mjs") };
}

export function enable({ root = HARNESS_ROOT, exec = defaultExec, platform = process.platform } = {}) {
  const { node, script } = taskCommand(root);
  if (platform === "win32") {
    const run = `"${node}" "${script}" run`;
    return exec("schtasks", ["/Create", "/F", "/SC", "DAILY", "/ST", "12:00", "/TN", TASK_NAME, "/TR", run]);
  }
  const current = exec("crontab", ["-l"]);
  const kept = current.status === 0 ? current.out.split("\n").filter((l) => l && !l.includes(CRON_MARK)) : [];
  const line = `0 12 * * * "${node}" "${script}" run >/dev/null 2>&1 ${CRON_MARK}`;
  return exec("crontab", ["-"], `${[...kept, line].join("\n")}\n`);
}

export function disable({ exec = defaultExec, platform = process.platform } = {}) {
  if (platform === "win32") return exec("schtasks", ["/Delete", "/F", "/TN", TASK_NAME]);
  const current = exec("crontab", ["-l"]);
  if (current.status !== 0) return { status: 0, out: "no crontab" };
  const kept = current.out.split("\n").filter((l) => l && !l.includes(CRON_MARK));
  return exec("crontab", ["-"], kept.length ? `${kept.join("\n")}\n` : "");
}

export function isEnabled({ exec = defaultExec, platform = process.platform } = {}) {
  if (platform === "win32") return exec("schtasks", ["/Query", "/TN", TASK_NAME]).status === 0;
  const current = exec("crontab", ["-l"]);
  return current.status === 0 && current.out.includes(CRON_MARK);
}

function main(argv = process.argv.slice(2)) {
  const command = argv[0];
  if (command === "run") {
    const result = runUpdate();
    log(`${result.ok ? "ok" : "fail"} ${result.message}`);
    console.log(`auto-update: ${result.ok ? "ok" : "failed"} ${result.message}`);
    return result.ok ? 0 : 1;
  }
  if (command === "enable" || command === "disable") {
    const result = command === "enable" ? enable() : disable();
    console.log(`auto-update: ${command} ${result.status === 0 ? "done" : `failed: ${result.out}`}`);
    return result.status === 0 ? 0 : 1;
  }
  if (command === "status") {
    const source = readSource();
    const head = source ? (() => { try { return execFileSync("git", ["-C", source.source, "rev-parse", "HEAD"], { encoding: "utf8" }).trim(); } catch { return null; } })() : null;
    console.log(JSON.stringify({ source: source?.source ?? null, installed: source?.commit ?? null, sourceHead: head, dailyTask: isEnabled() }, null, 2));
    return 0;
  }
  console.error("usage: node auto-update.mjs <run|enable|disable|status>");
  return 1;
}

if (isMain(import.meta.url)) process.exitCode = main();
