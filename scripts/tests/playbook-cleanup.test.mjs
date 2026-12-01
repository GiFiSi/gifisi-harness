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

test("the router makes verified work a local commit, and publishes only with the grant and through a check", () => {
  const router = readFileSync(path.join(ROOT, "core", "harness", "router.md"), "utf8");
  const rule = router.split("**Checkpoint commits.**")[1]?.split("\n")[0] ?? "";
  assert.match(rule, /does not have to ask/);
  assert.match(rule, /git init/);
  assert.match(rule, /Never commit `\.env\*`/);
  const publishing = router.split("**Publishing.**")[1]?.split("\n")[0] ?? "";
  assert.match(publishing, /autonomy\.json` has `"publish": true`/);
  assert.match(publishing, /autonomy.mjs" publish <pr>`/);
  assert.match(publishing, /with no tests, leave the work on its branch/);
  assert.match(publishing, /Without that grant, ask once before pushing/);
  assert.match(publishing, /autonomy\.mjs log "<what>" "<how to undo>"/);
});

test("questions to the user are one friendly sentence that says whether it can be undone", () => {
  const router = readFileSync(path.join(ROOT, "core", "harness", "router.md"), "utf8");
  assert.match(router, /Ask in one friendly sentence in the user's language that says what will happen and whether it can be undone/);
  assert.match(router, /Never hand the user an error message or jargon/);
});

for (const name of ["feature", "bug-fix"]) {
  test(`${name} playbook ends with a local commit and opens a PR only on agreement`, () => {
    const steps = readFileSync(path.join(ROOT, "core", "playbooks", `${name}.md`), "utf8").split("## Steps")[1].split("## Step notes")[0];
    const last = steps.trim().split("\n").at(-1);
    assert.match(last, /Commit .*locally/);
    assert.match(last, /only when the project ships through PRs or the user agreed to push/);
  });
}

test("feature design that touches permissions, security, user data or money goes through interrogate", () => {
  const steps = readFileSync(path.join(ROOT, "core", "playbooks", "feature.md"), "utf8").split("## Steps")[1].split("## Step notes")[0];
  assert.match(steps, /permissions, security, user data or money first goes through `core\/skills\/interrogate\/SKILL\.md`, logged with phase `interrogate`/);
});
