// Tests for scripts/context-guard.mjs, the UserPromptSubmit hook that stops a chat from growing
// without limit: silent below the warn limit, a plan-a-rotation nudge between the limits, and a
// rotation demand over the max. It never fails the user's prompt.
import assert from "node:assert/strict";
import { spawnSync } from "../lib/proc.mjs";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { checkChildProcess } from "../lib/proc-checks.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const HOOK = path.join(ROOT, "scripts", "context-guard.mjs");
const DEFAULTS = { warn: 200000, max: 350000, bytesPerToken: 12 };

const tmp = (t, prefix = "gifisi-context-guard-") => {
  const dir = mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
};

const user = (text = "hello") => JSON.stringify({ type: "user", message: { role: "user", content: text } });
const assistant = (cacheRead) => JSON.stringify({
  type: "assistant",
  message: { role: "assistant", model: "claude-opus-5-5", usage: { input_tokens: 2, cache_creation_input_tokens: 100, cache_read_input_tokens: cacheRead, output_tokens: 50 } },
});
const compact = (postTokens) => JSON.stringify({ type: "system", subtype: "compact_boundary", compactMetadata: { trigger: "auto", preTokens: 400000, postTokens } });
const writeTranscript = (dir, lines, name = "session.jsonl") => {
  const file = path.join(dir, name);
  writeFileSync(file, `${lines.join("\n")}\n`);
  return file;
};
// A transcript with no usage figure, so its size alone is the estimate.
const bulk = (dir, bytes) => writeTranscript(dir, Array.from({ length: Math.ceil(bytes / 1000) }, () => user("x".repeat(960))), `bulk-${bytes}.jsonl`);

function run(input, env = {}) {
  const r = spawnSync(process.execPath, [HOOK], { input: typeof input === "string" ? input : JSON.stringify(input), encoding: "utf8", env: { ...process.env, ...env } });
  return { status: r.status, out: r.stdout, err: r.stderr };
}
const prompt = (transcript_path) => ({ hook_event_name: "UserPromptSubmit", session_id: "s1", prompt: "continue the work please", transcript_path });

test("under the warn limit the hook prints nothing", (t) => {
  const file = writeTranscript(tmp(t), [user(), assistant(100000)]);
  const r = run(prompt(file));
  assert.equal(r.status, 0);
  assert.equal(r.out, "");
});

test("between the limits the hook asks the agent to plan a rotation and prefer a cheaper model", (t) => {
  const file = writeTranscript(tmp(t), [user(), assistant(250000)]);
  const r = run(prompt(file));
  assert.equal(r.status, 0);
  assert.match(r.out, /\[gifisi-harness context guard\]/);
  assert.match(r.out, /about 250k tokens/);
  assert.match(r.out, /Plan a rotation/);
  assert.match(r.out, /cheaper model/);
  assert.match(r.out, /\/model/);
  assert.match(r.out, /subagent/);
  assert.doesNotMatch(r.out, /Before any other work/, "the obligation is only for the max zone");
});

test("over the max the hook demands pause-safely then a successor session with session-pickup", (t) => {
  const file = writeTranscript(tmp(t), [user(), assistant(400000)]);
  const r = run(prompt(file));
  assert.equal(r.status, 0);
  assert.match(r.out, /about 400k tokens/);
  assert.match(r.out, /Before any other work/);
  assert.match(r.out, /core\/playbooks\/pause-safely\.md/);
  assert.match(r.out, /core\/playbooks\/session-pickup\.md/);
});

test("the usage figure of the last reply wins over file size, and sidechain replies are ignored", (t) => {
  const side = JSON.stringify({ type: "assistant", isSidechain: true, message: { usage: { input_tokens: 900000, output_tokens: 1 } } });
  const file = writeTranscript(tmp(t), [user("y".repeat(6_000_000)), assistant(300000), user(), side]);
  const r = run(prompt(file));
  assert.match(r.out, /about 300k tokens/);
  assert.match(r.out, /Plan a rotation/);
});

test("with no usage figure the file size is the estimate, at the configured bytes per token", (t) => {
  const dir = tmp(t);
  assert.equal(run(prompt(bulk(dir, 1_000_000))).out, "", "1 MB is about 83k tokens");
  assert.match(run(prompt(bulk(dir, 3_000_000))).out, /Plan a rotation/, "3 MB is about 250k tokens");
  assert.match(run(prompt(bulk(dir, 5_000_000))).out, /Before any other work/, "5 MB is about 417k tokens");
});

test("a compaction after the last reply resets the estimate to the size it recorded", (t) => {
  const dir = tmp(t);
  assert.equal(run(prompt(writeTranscript(dir, [user(), assistant(400000), compact(30000)]))).out, "");
  assert.match(run(prompt(writeTranscript(dir, [compact(30000), user(), assistant(400000)], "b.jsonl"))).out, /Before any other work/);
});

test("limits come from the config file and the env vars override them", async (t) => {
  const { loadLimits } = await import("../context-guard.mjs");
  assert.deepEqual(loadLimits({ root: ROOT, env: {} }), DEFAULTS, "the shipped core/harness/limits.json");
  const root = tmp(t);
  mkdirSync(path.join(root, "core", "harness"), { recursive: true });
  const config = path.join(root, "core", "harness", "limits.json");
  writeFileSync(config, JSON.stringify({ warn: 10, max: 20, bytesPerToken: 4 }));
  assert.deepEqual(loadLimits({ root, env: {} }), { warn: 10, max: 20, bytesPerToken: 4 });
  assert.deepEqual(loadLimits({ root, env: { GIFISI_CONTEXT_WARN: "15", GIFISI_CONTEXT_MAX: "30" } }), { warn: 15, max: 30, bytesPerToken: 4 });
  assert.deepEqual(loadLimits({ root, env: { GIFISI_CONTEXT_WARN: "abc", GIFISI_CONTEXT_MAX: "-1" } }), { warn: 10, max: 20, bytesPerToken: 4 }, "unusable values are ignored");
  assert.deepEqual(loadLimits({ root, env: { GIFISI_CONTEXT_WARN: "50" } }), { warn: 200000, max: 350000, bytesPerToken: 4 }, "a warn limit at or above max falls back to the default pair");
  writeFileSync(config, "{ not json");
  assert.deepEqual(loadLimits({ root, env: {} }), DEFAULTS, "a broken config falls back to the defaults");
});

test("the env vars change the zones of the running hook, and GIFISI_CONTEXT_GUARD=0 turns it off", (t) => {
  const file = writeTranscript(tmp(t), [user(), assistant(5000)]);
  assert.equal(run(prompt(file)).out, "");
  assert.match(run(prompt(file), { GIFISI_CONTEXT_WARN: "1000", GIFISI_CONTEXT_MAX: "100000" }).out, /Plan a rotation/);
  assert.match(run(prompt(file), { GIFISI_CONTEXT_WARN: "1000", GIFISI_CONTEXT_MAX: "2000" }).out, /Before any other work/);
  assert.equal(run(prompt(file), { GIFISI_CONTEXT_WARN: "1000", GIFISI_CONTEXT_MAX: "2000", GIFISI_CONTEXT_GUARD: "0" }).out, "");
});

test("a missing or unreadable transcript and malformed input print nothing and exit 0", (t) => {
  const dir = tmp(t);
  const cases = [
    prompt(path.join(dir, "nope.jsonl")),
    prompt(dir),
    { prompt: "no transcript path" },
    { transcript_path: 42 },
    "",
    "{ not json",
    "null",
    "[]",
  ];
  for (const input of cases) {
    const r = run(input, { GIFISI_CONTEXT_WARN: "1", GIFISI_CONTEXT_MAX: "2" });
    assert.equal(r.status, 0, JSON.stringify(input));
    assert.equal(r.out, "", JSON.stringify(input));
  }
  const garbage = path.join(dir, "garbage.jsonl");
  writeFileSync(garbage, "not json at all\n{broken\n");
  assert.equal(run(prompt(garbage), { GIFISI_CONTEXT_WARN: "1000000", GIFISI_CONTEXT_MAX: "2000000" }).out, "");
});

test("the context guard starts no child process outside scripts/lib/proc.mjs", () => {
  assert.ok(readFileSync(HOOK, "utf8").length > 0, "the hook script exists");
  const problems = checkChildProcess(ROOT).filter((p) => p.file === "scripts/context-guard.mjs");
  assert.deepEqual(problems, []);
});

test("the installed context guard reads the installed limits and demands rotation over the max", async (t) => {
  const { installGlobal } = await import("../sync-harnesses.mjs");
  const home = tmp(t, "gifisi-guard-home-");
  installGlobal(home, { out: () => {}, hooks: true });
  const settings = JSON.parse(readFileSync(path.join(home, ".claude", "settings.json"), "utf8"));
  const commands = settings.hooks.UserPromptSubmit.flatMap((g) => g.hooks.map((h) => h.command));
  assert.ok(commands.some((c) => c.endsWith('scripts/context-guard.mjs"')), "registered for UserPromptSubmit");
  const file = writeTranscript(tmp(t), [user(), assistant(400000)]);
  const installed = path.join(home, ".gifisi-harness", "scripts", "context-guard.mjs");
  const r = spawnSync(process.execPath, [installed], { input: JSON.stringify(prompt(file)), encoding: "utf8" });
  assert.equal(r.stderr, "");
  assert.match(r.stdout, /Before any other work/);
  assert.ok(r.stdout.includes(`${home.split(path.sep).join("/")}/.gifisi-harness/core/playbooks/pause-safely.md`), "names the installed playbook");
});
