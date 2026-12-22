// The manifest lists scripts by hand, and forgetting one broke installs twice in one day: a lib file a
// project script imports (routes.mjs, language.mjs) was not copied. These checks make that a failing
// test instead of a broken install.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { checkScriptLists } from "../lib/manifest-checks.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

function fixture(t, files) {
  const root = mkdtempSync(path.join(os.tmpdir(), "gifisi-manifest-lists-"));
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, "scripts", rel)), { recursive: true });
    writeFileSync(path.join(root, "scripts", rel), text);
  }
  return root;
}

test("a project script that imports a lib file missing from projectScripts is reported", (t) => {
  const root = fixture(t, { "gate.mjs": 'import { x } from "./lib/helper.mjs";\n', "lib/helper.mjs": 'import { y } from "./deep.mjs";\n', "lib/deep.mjs": "export const y = 1;\n" });
  const manifest = { scripts: ["gate.mjs", "lib/helper.mjs", "lib/deep.mjs"], projectScripts: ["gate.mjs"] };
  const problems = checkScriptLists(root, manifest);
  assert.ok(problems.some((p) => /lib\/helper\.mjs/.test(p) && /projectScripts/.test(p)), problems.join("\n"));
  assert.ok(problems.some((p) => /lib\/deep\.mjs/.test(p) && /projectScripts/.test(p)), "the dependency of a dependency counts too");
});

test("a script file that is not in manifest.scripts, and a listed script that does not exist, are reported", (t) => {
  const root = fixture(t, { "gate.mjs": "export const a = 1;\n", "forgotten.mjs": "export const b = 1;\n" });
  const problems = checkScriptLists(root, { scripts: ["gate.mjs", "ghost.mjs"], projectScripts: ["gate.mjs"] });
  assert.ok(problems.some((p) => /forgotten\.mjs/.test(p) && /manifest\.scripts/.test(p)));
  assert.ok(problems.some((p) => /ghost\.mjs/.test(p) && /does not exist/.test(p)));
});

test("complete lists pass", (t) => {
  const root = fixture(t, { "gate.mjs": 'import { x } from "./lib/helper.mjs";\n', "lib/helper.mjs": "export const x = 1;\n" });
  assert.deepEqual(checkScriptLists(root, { scripts: ["gate.mjs", "lib/helper.mjs"], projectScripts: ["gate.mjs", "lib/helper.mjs"] }), []);
});

test("this repository's manifest lists every script and every dependency of a project script", () => {
  const manifest = JSON.parse(readFileSync(path.join(ROOT, "core", "harness", "manifest.json"), "utf8"));
  assert.deepEqual(checkScriptLists(ROOT, manifest), []);
});
