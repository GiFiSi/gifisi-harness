// Blocks personal and infrastructure details from reaching a public repository. The rules are
// general: they detect classes of data, never a list of someone's names. Classes: user home folders
// of any user, IP addresses, e-mail addresses, secret formats, and the local host names read at run
// time from this machine's SSH config and hostname (never stored in the repository).
// It scans every tracked file of any extension, in the working tree or at a git revision.
//
//   node scripts/privacy-check.mjs [--root DIR] [--rev REF] [--git-dir DIR]
//
// Exit 0 = clean, 1 = findings (each says how to fix it). Neutral examples pass: <user-home>,
// user@example.com, 192.0.2.1 (documentation ranges). A project that accepts a path on purpose lists
// its prefix in `.gifisi/privacy-allow.txt`, one per line.
import { existsSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "./lib/proc.mjs";

const SELF_ALLOWED = new Set(["scripts/privacy-check.mjs", "scripts/tests/privacy-check.test.mjs", "scripts/tests/push-guard.test.mjs"]);
const PLACEHOLDER = /^(me|user|users|you|someone|john|jane|public|default|name|username|runner|admin|example|foo|bar|alice|bob|dev|root|\$.*|%.*|<.*|\{.*|\.\.\.|x+)$/i;
const FILE_TLD = /^(md|mjs|cjs|js|ts|tsx|json|yml|yaml|txt|tsv|css|html|sh|py|lock|toml)$/i;
const SAFE_MAIL_DOMAIN = /(^|\.)(example\.\w+|localhost|local|test|invalid|noreply\.github\.com|anthropic\.com|github\.com|g\.us)$/i;
const BIN = /\.(png|jpe?g|gif|ico|pdf|zip|gz|woff2?|ttf)$/i;
const DOC_IP = /^(0\.|127\.|255\.|192\.0\.2\.|198\.51\.100\.|203\.0\.113\.)/;
const SECRETS = [
  [/\bgh[pousr]_[A-Za-z0-9]{20,}/, "GitHub token"],
  [/\bgithub_pat_[A-Za-z0-9_]{20,}/, "GitHub token"],
  [/\bsk-[A-Za-z0-9_-]{20,}/, "API key"],
  [/\bAKIA[0-9A-Z]{16}\b/, "AWS access key"],
  [/\bxox[abprs]-[A-Za-z0-9-]{10,}/, "Slack token"],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, "private key"],
];

// Host names that identify this machine or the servers it reaches: read now, never written down.
export function localHostNames(home = os.homedir()) {
  const names = [];
  const ssh = path.join(home, ".ssh", "config");
  if (existsSync(ssh)) {
    for (const m of readFileSync(ssh, "utf8").matchAll(/^\s*Host\s+(.+)$/gim)) {
      for (const alias of m[1].split(/\s+/)) if (alias && !/[*?!]/.test(alias) && alias.length >= 4) names.push(alias);
    }
  }
  try { const h = os.hostname(); if (h && h.length >= 4) names.push(h); } catch { /* no host name available */ }
  return [...new Set(names)];
}

export function scanText(name, text, hosts = []) {
  const out = [];
  const add = (kind, value, fix) => out.push({ file: name, kind, value, fix });
  for (const m of text.matchAll(/\b[A-Za-z]:[\\/]+Users[\\/]+([^\\/\s"'`<>)*:]+)/gi)) if (!PLACEHOLDER.test(m[1])) add("user folder", m[0], "replace it with a neutral placeholder such as <user-home>");
  for (const m of text.matchAll(/(?<![\w.:])\/(?:home|Users)\/([A-Za-z0-9._-]+)/g)) if (!PLACEHOLDER.test(m[1])) add("user folder", m[0], "replace it with a neutral placeholder such as <user-home>");
  for (const m of text.matchAll(/(?<![\w.-])((?:\d{1,3}\.){3}\d{1,3})(?![\w-]|\.\d)/g)) {
    if (m[1].split(".").every((n) => Number(n) <= 255) && !DOC_IP.test(m[1])) add("IP address", m[1], "remove it or use a documentation address such as 192.0.2.1; keep real addresses in a local profile");
  }
  for (const m of text.matchAll(/[\w.+-]+@([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.([A-Za-z]{2,}))/g)) {
    if (FILE_TLD.test(m[2]) || SAFE_MAIL_DOMAIN.test(m[1])) continue;
    add("e-mail", m[0], "remove it or use a noreply or example.com address");
  }
  for (const [re, label] of SECRETS) if (re.test(text)) add("secret", label, "remove it and rotate it: a secret that reached any file may already be exposed");
  const lower = text.toLowerCase();
  for (const host of hosts) if (lower.includes(host.toLowerCase())) add("local host name", host, "replace it with a neutral placeholder such as <server-alias>");
  return out;
}

function git(args, cwd, gitDir) {
  const base = gitDir ? ["--git-dir", gitDir] : [];
  return spawnSync("git", [...base, ...args], { cwd, encoding: "utf8", maxBuffer: 1 << 28 });
}

export function scanRepo({ root = process.cwd(), rev, gitDir, hosts = localHostNames() } = {}) {
  const allow = [];
  const allowFile = path.join(root, ".gifisi", "privacy-allow.txt");
  if (existsSync(allowFile)) allow.push(...readFileSync(allowFile, "utf8").split(/\r?\n/).map((s) => s.trim()).filter(Boolean));
  const target = rev ?? "HEAD";
  const list = git(["ls-tree", "-r", target], root, gitDir);
  if (list.status !== 0) throw new Error(`cannot list files at ${target}: ${list.stderr}`);
  const files = list.stdout.split("\n").filter(Boolean).map((l) => ({ sha: l.split(/\s/)[2], name: l.slice(l.indexOf("\t") + 1) }))
    .filter((f) => !BIN.test(f.name) && !SELF_ALLOWED.has(f.name) && !allow.some((p) => f.name.startsWith(p)));
  const base = gitDir ? ["--git-dir", gitDir] : [];
  const batch = spawnSync("git", [...base, "cat-file", "--batch"], { cwd: root, input: files.map((f) => f.sha).join("\n") + "\n", maxBuffer: 1 << 29 });
  if (batch.status !== 0) throw new Error(`cannot read files at ${target}: ${batch.stderr}`);
  const buf = batch.stdout;
  const findings = [];
  let pos = 0;
  for (const f of files) {
    const nl = buf.indexOf(10, pos);
    const size = Number(buf.subarray(pos, nl).toString().split(" ")[2]);
    const body = buf.subarray(nl + 1, nl + 1 + size);
    pos = nl + 1 + size + 1;
    if (body.includes(0)) continue;
    findings.push(...scanText(f.name, body.toString("utf8"), hosts));
  }
  return findings;
}

// Scan what each given commit adds or changes, so a leak that a later commit removes is still
// found: it would be exposed the moment the branch is pushed. Returns findings with the commit.
export function scanCommits({ root = process.cwd(), commits, hosts = localHostNames() }) {
  const allow = [];
  const allowFile = path.join(root, ".gifisi", "privacy-allow.txt");
  if (existsSync(allowFile)) allow.push(...readFileSync(allowFile, "utf8").split(/\r?\n/).map((s) => s.trim()).filter(Boolean));
  const seen = new Set();
  const items = [];
  for (const commit of commits) {
    const tree = git(["diff-tree", "-r", "-m", "--root", "--no-commit-id", "--diff-filter=AM", commit], root);
    if (tree.status !== 0) throw new Error(`cannot read commit ${commit}: ${tree.stderr}`);
    for (const line of tree.stdout.split("\n").filter(Boolean)) {
      const sha = line.split(/\s/)[3];
      const name = line.slice(line.indexOf("\t") + 1);
      if (!sha || seen.has(`${commit}:${sha}:${name}`) || BIN.test(name) || SELF_ALLOWED.has(name) || allow.some((p) => name.startsWith(p))) continue;
      seen.add(`${commit}:${sha}:${name}`);
      items.push({ commit, sha, name });
    }
  }
  if (items.length === 0) return [];
  const batch = spawnSync("git", ["cat-file", "--batch"], { cwd: root, input: items.map((i) => i.sha).join("\n") + "\n", maxBuffer: 1 << 29 });
  if (batch.status !== 0) throw new Error(`cannot read file contents: ${batch.stderr}`);
  const buf = batch.stdout;
  const findings = [];
  let pos = 0;
  for (const item of items) {
    const nl = buf.indexOf(10, pos);
    const size = Number(buf.subarray(pos, nl).toString().split(" ")[2]);
    const body = buf.subarray(nl + 1, nl + 1 + size);
    pos = nl + 1 + size + 1;
    if (body.includes(0)) continue;
    for (const f of scanText(item.name, body.toString("utf8"), hosts)) findings.push({ ...f, commit: item.commit.slice(0, 7) });
  }
  return findings;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = (flag) => { const i = process.argv.indexOf(flag); return i >= 0 ? process.argv[i + 1] : undefined; };
  const findings = scanRepo({ root: arg("--root") ?? process.cwd(), rev: arg("--rev"), gitDir: arg("--git-dir") });
  if (findings.length === 0) { console.log("privacy-check: OK (no user folders, IPs, e-mails, secrets or local host names in tracked files)"); process.exit(0); }
  console.error(`privacy-check: ${findings.length} finding(s); nothing may leave this machine until they are fixed`);
  for (const f of findings) console.error(`  ${f.file}: ${f.kind} "${f.value}" -> ${f.fix}`);
  process.exit(1);
}
