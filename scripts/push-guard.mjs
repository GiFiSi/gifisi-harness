#!/usr/bin/env node
// PreToolUse hook (Bash and PowerShell): nothing leaves this machine with a personal or
// infrastructure detail in it. Before a command that sends commits (`git push`, `gh pr create`,
// `gh repo sync`) runs, it scans every commit that would go out (the range remote..local of each
// ref being sent, not only the last commit) with scripts/privacy-check.mjs, and refuses the command
// when anything is found. A leak that a later commit removes is still caught: the branch would
// expose it the moment it is pushed. Not a git hook: it lives in the agent's tool call.
//
// Blocks by exit code 2 with the reason on stderr. Any other command passes untouched. When the
// command sends commits and the scan cannot run, it blocks too (fail closed): a privacy rule that
// silently stops working is worse than a refused push.
import { readFileSync } from "node:fs";
import path from "node:path";
import { isMain } from "./lib/paths.mjs";
import { spawnSync } from "./lib/proc.mjs";
import { scanCommits } from "./privacy-check.mjs";

const git = (cwd, args) => spawnSync("git", args, { cwd, encoding: "utf8", maxBuffer: 1 << 26 });

// Words of a command with quotes removed and shell redirections (2>&1, > file, < file) dropped,
// so they are never mistaken for a branch or a path.
function words(text) {
  const out = [];
  let skipNext = false;
  for (const m of text.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)) {
    const quoted = m[1] ?? m[2];
    const w = quoted ?? m[3];
    if (skipNext) { skipNext = false; continue; }
    if (quoted === undefined && /^(\d*|&)(>>?|<)/.test(w)) {
      if (/^(\d*|&)(>>?|<)$/.test(w)) skipNext = true;
      continue;
    }
    out.push(w);
  }
  return out;
}

// Git Bash on Windows writes paths as /c/dir or /tmp/dir, but node needs C:/dir. A path
// that cannot be converted is left alone and then fails closed when the directory cannot be used.
function nativePath(base, p) {
  if (process.platform === "win32" && p.startsWith("/")) {
    const drive = p.match(/^\/([a-zA-Z])(\/.*)?$/);
    if (drive) return `${drive[1].toUpperCase()}:${drive[2] ?? "/"}`;
    const mapped = spawnSync("cygpath", ["-m", p], { encoding: "utf8" });
    if (mapped.status === 0 && mapped.stdout.trim()) return mapped.stdout.trim();
  }
  return path.resolve(base, p);
}

// The sending commands in a shell command line, each with the directory it runs in.
export function sendingCommands(command, cwd) {
  const found = [];
  let dir = cwd;
  for (const raw of String(command).split(/&&|\|\||;|\||\r?\n/)) {
    const seg = raw.trim();
    const cd = seg.match(/^(?:cd|Set-Location)\s+(?:-Path\s+)?(.+)$/i);
    if (cd) { dir = nativePath(dir, words(cd[1])[0] ?? "."); continue; }
    const w = words(seg);
    const bin = (w[0] ?? "").replace(/^.*[\\/]/, "").replace(/\.exe$/i, "").toLowerCase();
    if (bin === "git") {
      let i = 1;
      let where = dir;
      while (i < w.length && w[i].startsWith("-")) {
        if (w[i] === "-C") { where = nativePath(where, w[i + 1] ?? "."); i += 2; } else if (w[i] === "-c") i += 2; else i += 1;
      }
      if (w[i] === "push") found.push({ kind: "push", args: w.slice(i + 1), dir: where });
    } else if (bin === "gh" && ((w[1] === "pr" && w[2] === "create") || (w[1] === "repo" && w[2] === "sync"))) {
      found.push({ kind: "gh", args: [], dir });
    }
  }
  return found;
}

// The commits that would go out: reachable from what is being sent, and on no remote yet.
export function outgoingCommits(send, run = git) {
  const remotes = run(send.dir, ["remote"]);
  if (remotes.status !== 0) throw new Error(`not a git repository, or git failed: ${String(remotes.stderr ?? remotes.error?.message ?? "").trim()}`);
  const remoteNames = remotes.stdout.split("\n").filter(Boolean);
  let revs = [];
  let remote = null;
  if (send.kind === "gh") revs = ["HEAD"];
  else {
    const flags = send.args.filter((a) => a.startsWith("-"));
    const positional = send.args.filter((a) => !a.startsWith("-"));
    if (flags.some((f) => f === "-d" || f === "--delete")) return [];
    if (positional.length && remoteNames.includes(positional[0])) remote = positional.shift();
    else if (!positional.length && remoteNames.includes("origin")) remote = "origin";
    if (flags.includes("--all") || flags.includes("--mirror")) revs.push("--branches");
    if (flags.includes("--tags") || flags.includes("--mirror")) revs.push("--tags");
    for (const spec of positional) {
      const src = spec.replace(/^\+/, "").split(":")[0];
      if (src) revs.push(src);
    }
    if (!revs.length) revs = ["HEAD"];
  }
  const range = run(send.dir, ["rev-list", ...revs, "--not", remote ? `--remotes=${remote}` : "--remotes"]);
  if (range.status !== 0) throw new Error(`cannot work out what would be sent: ${String(range.stderr ?? range.error?.message ?? "").trim()}`);
  return range.stdout.split("\n").filter(Boolean);
}

export function check(command, cwd) {
  const problems = [];
  for (const send of sendingCommands(command, cwd)) {
    let commits;
    try {
      commits = outgoingCommits(send);
    } catch (error) {
      problems.push(`could not verify what \`${send.kind === "push" ? "git push" : "gh"}\` would send (${error.message}); nothing is sent until it can be checked`);
      continue;
    }
    if (commits.length === 0) continue;
    try {
      for (const f of scanCommits({ root: send.dir, commits })) {
        problems.push(`commit ${f.commit}, ${f.file}: ${f.kind} "${f.value}" -> ${f.fix}`);
      }
    } catch (error) {
      problems.push(`could not scan ${commits.length} commit(s) (${error.message}); nothing is sent until they can be checked`);
    }
  }
  return problems;
}

function main() {
  let event;
  try {
    event = JSON.parse(readFileSync(0, "utf8"));
  } catch {
    return;
  }
  const command = event?.tool_input?.command;
  if (typeof command !== "string") return;
  const problems = check(command, typeof event.cwd === "string" && event.cwd ? event.cwd : process.cwd());
  if (problems.length === 0) return;
  process.stderr.write(`[gifisi-harness push guard] Not sent: ${problems.length} personal or infrastructure detail(s) in the commits that would go out. This repository may be public, so nothing leaves until they are fixed.\n${problems.slice(0, 10).map((p) => `  ${p}`).join("\n")}\nFix them in the commits (amend or rewrite the unpushed commits: they are not on any remote yet), then send again.\n`);
  process.exit(2);
}

if (isMain(import.meta.url)) main();
