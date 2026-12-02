// The general harness must not carry one user's setup. Names of a user's servers, services and
// incidents belong in a pack under core/packs/ or in a local profile, never in playbooks, principles,
// skills or the scripts and tests that ship to everyone.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const PERSONAL = /n8n|evolution api|casaos|order[- ]collector|ColetorPedidos/i;
const SELF = "scripts/tests/core-neutral.test.mjs";
const EXEMPT = new Set([SELF, "scripts/tests/servidor-pack.test.mjs", "scripts/tests/routing-eval.test.mjs"]);

function walk(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(abs, out);
    else if (/\.(md|mjs|json)$/.test(entry.name)) out.push(abs);
  }
  return out;
}

test("no general playbook, principle, skill, script or test names a user's own server or incident", () => {
  const roots = ["core/playbooks", "core/principles", "core/skills", "core/prompts", "core/templates", "scripts"];
  const hits = [];
  for (const rel of roots) {
    for (const file of walk(path.join(ROOT, rel))) {
      const name = path.relative(ROOT, file).split(path.sep).join("/");
      if (EXEMPT.has(name)) continue;
      const text = readFileSync(file, "utf8");
      const found = text.match(PERSONAL);
      if (found) hits.push(`${name}: "${found[0]}"`);
    }
  }
  assert.deepEqual(hits, [], "move it into core/packs/<pack>/ or write a neutral example");
});
