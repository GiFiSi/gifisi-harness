// Feature and bug-fix work must be cleaned before it is declared done, without needing a commit or a PR.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

for (const name of ["feature", "bug-fix"]) {
  test(`${name} playbook has a step that loads no-comments and unslop`, () => {
    const text = readFileSync(path.join(ROOT, "core", "playbooks", `${name}.md`), "utf8");
    const steps = text.split("## Steps")[1].split("## Step notes")[0];
    assert.match(steps, /core\/skills\/no-comments\/SKILL\.md/);
    assert.match(steps, /core\/skills\/unslop\/SKILL\.md/);
    assert.doesNotMatch(steps.split("\n").filter((l) => /no-comments/.test(l)).join(" "), /opening-a-pr|commit/i, "the cleanup step must not depend on a commit or a PR");
  });
}
