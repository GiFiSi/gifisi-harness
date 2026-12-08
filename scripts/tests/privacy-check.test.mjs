// The privacy gate: nothing personal or infrastructure-specific may leave this machine. The scanner
// reads every tracked file, and `autonomy.mjs publish` refuses to merge a PR that carries a finding.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { spawnSync } from "../lib/proc.mjs";
import { scanRepo, scanText } from "../privacy-check.mjs";

const kinds = (text, hosts) => scanText("f.txt", text, hosts).map((f) => f.kind);

test("a real user folder is a finding on Windows, Linux and macOS, a placeholder is not", () => {
  assert.deepEqual(kinds("C:/Users/maria.silva/Documents"), ["user folder"]);
  assert.deepEqual(kinds("C:\\Users\\maria\\AppData"), ["user folder"]);
  assert.deepEqual(kinds("see /home/carlos/docs and /Users/ana/x"), ["user folder", "user folder"]);
  assert.deepEqual(kinds("C:/Users/John and /home/me and /home/runner and <user-home>"), []);
});

test("IPs and e-mail addresses are findings, documentation addresses and file names are not", () => {
  assert.deepEqual(kinds("ssh 192.168.0.12 and 10.1.2.3 and 8.8.8.8"), ["IP address", "IP address", "IP address"]);
  assert.deepEqual(kinds("curl 127.0.0.1 and 192.0.2.1"), []);
  assert.deepEqual(kinds("joao.souza@gmail.com"), ["e-mail"]);
  assert.deepEqual(kinds("noreply@github.com dev@direct.local a@example.com n@AGENTS.md 1@users.noreply.github.com"), []);
});

test("a local host name is a finding, case-insensitively, and public text is not", () => {
  assert.deepEqual(kinds("ssh my-box-server now", ["My-Box-Server"]), ["local host name"]);
  assert.deepEqual(kinds("nothing here", ["my-box-server"]), []);
});

test("secret formats are findings and example IPs are not", () => {
  const fake = ["gh", "p_", "a".repeat(30)].join("");
  assert.deepEqual(kinds(`token ${fake}`), ["secret"]);
  assert.deepEqual(kinds("-----BEGIN RSA PRIVATE KEY-----"), ["secret"]);
  assert.deepEqual(kinds("192.0.2.10 and 198.51.100.7 and 127.0.0.1 and version 1.2.3"), []);
  assert.deepEqual(kinds("server at 203.0.114.9"), ["IP address"]);
});

test("every finding says how to fix it", () => {
  for (const f of scanText("a.tsv", "C:/Users/rosa/x 10.0.0.9 pessoa@empresa.com.br", [])) assert.ok(f.fix.length > 10, `${f.kind} needs a fix hint`);
});

function repo(t, files) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "gifisi-privacy-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const git = (...args) => spawnSync("git", args, { cwd: dir, encoding: "utf8" });
  git("init", "-q");
  git("config", "user.email", "t@example.com");
  git("config", "user.name", "t");
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    writeFileSync(path.join(dir, name), text);
  }
  git("add", "-A");
  git("commit", "-q", "-m", "x");
  return dir;
}

test("the scan covers every file extension, history by revision, and honours the allow list", (t) => {
  const dir = repo(t, { "notes/decisions.tsv": "ok\tC:/Users/rosa/work\n", "a.md": "clean\n", ".gifisi/privacy-allow.txt": "fixtures/\n", "fixtures/x.txt": "10.0.0.9\n" });
  const found = scanRepo({ root: dir, hosts: [] });
  assert.deepEqual(found.map((f) => `${f.file}|${f.kind}`), ["notes/decisions.tsv|user folder"]);
  const clean = repo(t, { "a.md": "nothing personal\n" });
  assert.deepEqual(scanRepo({ root: clean, hosts: [] }), []);
});

test("the CLI exits 1 on a leak and 0 on a clean tree", (t) => {
  const script = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, "$1")), "..", "privacy-check.mjs");
  const bad = repo(t, { "x.json": '{"p":"/home/carlos/app"}\n' });
  const run = (cwd) => spawnSync(process.execPath, [script, "--root", cwd], { cwd, encoding: "utf8" });
  const leak = run(bad);
  assert.equal(leak.status, 1);
  assert.match(leak.stderr, /x\.json: user folder/);
  assert.equal(run(repo(t, { "x.json": "{}\n" })).status, 0);
});

test("publish refuses a PR that carries a finding and never reaches the merge", async (t) => {
  const { publish, setGrant } = await import("../autonomy.mjs");
  const { appendDecision } = await import("../log-decision.mjs");
  const root = mkdtempSync(path.join(os.tmpdir(), "gifisi-priv-root-"));
  const project = mkdtempSync(path.join(os.tmpdir(), "gifisi-priv-proj-"));
  t.after(() => { rmSync(root, { recursive: true, force: true }); rmSync(project, { recursive: true, force: true }); });
  setGrant("publish", true, { root });
  mkdirSync(path.join(project, ".gifisi"), { recursive: true });
  appendDecision({ log: path.join(project, ".gifisi", "decisions.tsv"), phase: "verify", decision: "tests", why: "before publish", evidence: "node scripts/run-tests.mjs", result: "pass" });
  const calls = [];
  const gh = (args) => { calls.push(args.join(" ")); return { out: "[]", status: 0 }; };
  const result = publish(7, { root, project, gh, privacy: () => [{ file: "a.tsv", kind: "user folder", value: "C:/Users/rosa", fix: "use <user-home>" }] });
  assert.equal(result.ok, false);
  assert.match(result.message, /privacy check found 1 .*a\.tsv: user folder/);
  assert.ok(!calls.some((c) => c.includes("merge")), "a leak never reaches gh pr merge");
});

test("this repository carries no personal or infrastructure detail (second barrier, runs in CI)", () => {
  const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, "$1")), "..", "..");
  assert.deepEqual(scanRepo({ root, rev: "HEAD", hosts: [] }).map((f) => `${f.file}: ${f.kind} ${f.value}`), []);
});
