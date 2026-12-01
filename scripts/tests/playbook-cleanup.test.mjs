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

test("the router makes verified work a local commit without being asked, and never pushes on its own", () => {
  const router = readFileSync(path.join(ROOT, "core", "harness", "router.md"), "utf8");
  const rule = router.split("**Checkpoint commits.**")[1]?.split("\n")[0] ?? "";
  assert.match(rule, /does not have to ask/);
  assert.match(rule, /git init/);
  assert.match(rule, /never commit `\.env\*`/);
  assert.match(rule, /pushing or opening a PR is outward-facing, so ask/);
});

for (const name of ["feature", "bug-fix"]) {
  test(`${name} playbook ends with a local commit and opens a PR only on agreement`, () => {
    const steps = readFileSync(path.join(ROOT, "core", "playbooks", `${name}.md`), "utf8").split("## Steps")[1].split("## Step notes")[0];
    const last = steps.trim().split("\n").at(-1);
    assert.match(last, /Commit .*locally/);
    assert.match(last, /only when the project ships through PRs or the user agreed to push/);
  });
}
