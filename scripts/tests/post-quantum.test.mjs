// The post-quantum readiness checklist lives once in security-review; the server pack and
// project bootstrap must keep pointing at it, so the rule cannot drift or silently disappear.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (...parts) => readFileSync(path.join(ROOT, ...parts), "utf8");

test("security-review holds the post-quantum readiness checklist", () => {
  const skill = read("core", "skills", "security-review", "SKILL.md");
  const section = skill.split("## Post-quantum readiness")[1]?.split("\n## ")[0] ?? "";
  assert.ok(section, "security-review must have a Post-quantum readiness section");
  for (const term of ["mlkem768x25519-sha256", "X25519MLKEM768", "OpenSSL 3.5", "FIPS 203", "FIPS 204", "FIPS 205", "harvest now, decrypt later", "Never write custom cryptography", "migration plan"]) {
    assert.ok(section.includes(term), `the checklist must mention ${term}`);
  }
});

for (const [name, parts] of [
  ["server review playbook", ["core", "packs", "servidor", "playbooks", "revisao.md"]],
  ["project bootstrap", ["core", "skills", "project-bootstrap", "SKILL.md"]],
]) {
  test(`${name} points at the post-quantum checklist instead of copying it`, () => {
    const text = read(...parts);
    assert.match(text, /core\/skills\/security-review\/SKILL\.md`?, section "Post-quantum readiness"|"Post-quantum readiness" checklist in `core\/skills\/security-review\/SKILL\.md`/);
    assert.doesNotMatch(text, /FIPS 20[345]/, "keep the checklist in one place");
  });
}
