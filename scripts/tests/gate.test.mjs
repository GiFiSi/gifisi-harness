// Unit tests for scripts/harness-gate.mjs, the UserPromptSubmit hook that makes the router fire.
import assert from "node:assert/strict";
import { spawnSync } from "../lib/proc.mjs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const GATE = path.join(ROOT, "scripts", "harness-gate.mjs");

function gate(input, env = {}, args = []) {
  const stdin = typeof input === "string" ? input : JSON.stringify(input);
  const result = spawnSync(process.execPath, [GATE, ...args], { input: stdin, encoding: "utf8", cwd: ROOT, env: { ...process.env, ...env } });
  return { status: result.status, out: result.stdout };
}

test("a real task gets the classified header, the playbook path and the skip rule", () => {
  const { status, out } = gate({ prompt: "corrigir o bug do carrinho que retorna 500 error" });
  assert.equal(status, 0);
  assert.match(out, /\[GIFISI-HARNESS\] Task Type: Bug fix/);
  assert.match(out, /Load: .*playbooks\/bug-fix\.md/);
  assert.match(out, /skip: <reason>/);
  assert.match(out, /skip is invalid when you need any tool/);
});

test("a long design note with one weak word is not forced into Bug fix", async () => {
  // 2026-12-02 12:07: about 150 words of design feedback said "erro" once and got the Bug fix header.
  const { readFileSync } = await import("node:fs");
  const prompt = readFileSync(path.join(ROOT, "tests", "fixtures", "routing", "erro-golden.txt"), "utf8");
  const { out } = gate({ prompt });
  assert.doesNotMatch(out, /Task Type: Bug fix/);
});

test("a status update that matches no route is not turned into a task", () => {
  // The real message after which an agent retried a rate-limited form outside the agreed schedule.
  const { out } = gate({ prompt: "Nem precisei colocar nada, passou direto" });
  assert.doesNotMatch(out, /Task Type:|follow the playbook/);
  assert.match(out, /No task route matched this message\. It may be a reply, a status update or a follow-up: do only what it asks and start no action the user did not request/);
});

test("acknowledgements, slash commands and empty prompts stay silent", () => {
  for (const prompt of ["ok", "sim", "pode fazer", "/model sonnet", "   ", "obrigado"]) {
    const { status, out } = gate({ prompt });
    assert.equal(status, 0, prompt);
    assert.equal(out, "", prompt);
  }
});

test("bad input fails open with exit 0 and no output", () => {
  for (const input of ["not json", "null", "42", "[]", "{}"]) {
    const { status, out } = gate(input);
    assert.equal(status, 0, input);
    assert.equal(out, "", input);
  }
});

test("short task prompts still get the gate; short replies stay silent", async () => {
  const { needsGate } = await import("../harness-gate.mjs");
  for (const prompt of ["fix bug", "run tests", "corrige isso", "bug fix"]) assert.equal(needsGate(prompt), true, prompt);
  for (const prompt of ["ok", "pode fazer", "obrigado", "beleza"]) assert.equal(needsGate(prompt), false, prompt);
});

test("Cursor gets its JSON envelope on the off, silent and error paths too", () => {
  const cursor = ["--agent=cursor"];
  for (const [input, env] of [
    [{ prompt: "corrigir o bug do carrinho" }, { GIFISI_GATE: "0" }],
    [{ prompt: "ok" }, {}],
    ["not json", {}],
  ]) {
    const { status, out } = gate(input, env, cursor);
    assert.equal(status, 0);
    assert.deepEqual(JSON.parse(out), { continue: true });
  }
});

test("GIFISI_GATE=0 turns the hook off", () => {
  const { status, out } = gate({ prompt: "corrigir o bug do carrinho" }, { GIFISI_GATE: "0" });
  assert.equal(status, 0);
  assert.equal(out, "");
});

test("a vague request that matches no route is left to the router instead of a forced fallback playbook", () => {
  const { out } = gate({ prompt: "preciso de ajuda com uma coisa grande e vaga no sistema" });
  assert.match(out, /If it does ask for new work, classify it with the router and print the header/);
});

test("a clear match carries no low-confidence warning", () => {
  const { out } = gate({ prompt: "corrigir o bug do carrinho que retorna 500 error" });
  assert.doesNotMatch(out, /Low confidence/);
});

test("quoted text in the prompt is ignored by the gate", () => {
  const prompt = "> Qual a saúde do projeto? falta o que? status do projeto\n\nPode proteger a branch main";
  const { out } = gate({ prompt });
  assert.doesNotMatch(out, /Task Type: Investigation/);
});

test("a project with no harness install gets a one-time adoption line; other folders do not", async (t) => {
  const { mkdirSync, mkdtempSync, rmSync, writeFileSync } = await import("node:fs");
  const os = await import("node:os");
  const { adoptionLine } = await import("../harness-gate.mjs");
  const base = mkdtempSync(path.join(os.tmpdir(), "gifisi-adopt-"));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const harness = path.join(base, "home", ".gifisi-harness");
  const project = path.join(base, "client-app");
  const loose = path.join(base, "notes");
  for (const dir of [harness, project, loose]) mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(project, "package.json"), "{}");
  const line = adoptionLine(project, harness);
  assert.match(line, /sync-harnesses\.mjs" --project ".*client-app"/);
  assert.equal(adoptionLine(loose, harness), null, "no project marker");
  assert.equal(adoptionLine(os.homedir(), harness), null, "home folder");
  assert.equal(adoptionLine(ROOT, ROOT), null, "the harness checkout itself");
  mkdirSync(path.join(project, ".gifisi"));
  assert.equal(adoptionLine(project, harness), null, "already installed");
});

test("the hook process reads the project folder from the event's cwd", async (t) => {
  const { mkdtempSync, rmSync, writeFileSync } = await import("node:fs");
  const os = await import("node:os");
  const project = mkdtempSync(path.join(os.tmpdir(), "gifisi-adopt-cwd-"));
  t.after(() => rmSync(project, { recursive: true, force: true }));
  writeFileSync(path.join(project, "package.json"), "{}");
  const { out } = gate({ prompt: "adicionar login com google no app", cwd: project });
  assert.match(out, /First task in this project/);
});

test("the gate offers the quick lane so small tasks skip the playbook and skills", () => {
  const { out } = gate({ prompt: "corrigir o bug do nome do projeto no package.json" });
  assert.match(out, /Quick lane: .*`Playbook: quick`.*without opening the playbook or skills/);
});

test("a client event behind a system-reminder block stays silent; user text behind one is still gated", () => {
  const reminder = "<system-reminder>\nThe session \"Codex hook\" you started did not start, so it never received the task. Tell the user.\n</system-reminder>\n\n";
  const event = `${reminder}<side-sessions-event>None of the sessions you started is working now; their notes are above.</side-sessions-event>`;
  assert.equal(gate({ prompt: event }).out, "");
  assert.equal(gate({ prompt: reminder }).out, "", "a reminder alone is not a task");
  assert.match(gate({ prompt: `${reminder}corrigir o bug do carrinho que retorna 500` }).out, /Task Type: Bug fix/);
});
