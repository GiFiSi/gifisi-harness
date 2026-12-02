// The servidor pack (U7): real server requests that never name the pack route to it, its
// playbook carries the user's production guards, and no host detail leaks into this public repo.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const PACK = path.join(ROOT, "core", "packs", "servidor");
const gate = (prompt) =>
  spawnSync(process.execPath, [path.join(ROOT, "scripts", "harness-gate.mjs")], { input: JSON.stringify({ prompt, cwd: ROOT }), encoding: "utf8" }).stdout;

function packText() {
  const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
  return walk(PACK).map((file) => readFileSync(file, "utf8")).join("\n");
}

// Real prompts from 2026-12-01 and 2026-12-02; none says "servidor".
for (const prompt of ["como está o relatório automático da empresa?", "A automação está se comportando bem? nenhum erro vai vir disso?"]) {
  test(`a real server request routes to the servidor pack: ${prompt}`, () => {
    const out = gate(prompt);
    assert.match(out, /Task Type: Server review \| Playbook: Server review/);
    assert.match(out, /core\/packs\/servidor\/playbooks\/revisao\.md/);
  });
}

test("the server review playbook carries every production guard the user set", () => {
  const steps = readFileSync(path.join(PACK, "playbooks", "revisao.md"), "utf8");
  const safe = readFileSync(path.join(PACK, "skills", "mudanca-segura", "SKILL.md"), "utf8");
  const both = `${steps}\n${safe}`;
  assert.match(both, /back up|backup or snapshot first/i, "backup before change");
  assert.match(both, /health check/i, "health check after change");
  assert.match(both, /roll ?back by itself|automatic rollback|restore the copies/i, "automatic rollback");
  assert.match(both, /Never delete data, volumes, databases or backups/, "never delete data or backups");
  assert.match(both, /Never print or store a secret/, "never print secrets");
  assert.match(both, /docker compose config/, "secret-dump commands listed");
  assert.match(both, /autonomy\.mjs log/, "every fix logged with its undo");
  assert.match(both, /list every piece of state the test writes/i, "test state never shares production state");
});

test("the pack names no host, user or path of the user's server", () => {
  const text = packText();
  assert.doesNotMatch(text, /<server-alias>|\/home\/|guilherme|documentacao-servidor|\b\d{1,3}(\.\d{1,3}){3}\b/);
});
