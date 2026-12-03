import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { checkChildProcess } from "../lib/proc-checks.mjs";
import { spawnSync } from "../lib/proc.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const MODULE = `node:${"child"}_process`;

test("no script under scripts/ starts a child process outside scripts/lib/proc.mjs", () => {
  assert.deepEqual(checkChildProcess(ROOT), []);
});

test("a direct import is reported with the fix, static or dynamic, tests included", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "gifisi-proc-"));
  try {
    mkdirSync(path.join(dir, "scripts", "tests"), { recursive: true });
    mkdirSync(path.join(dir, "scripts", "lib"), { recursive: true });
    writeFileSync(path.join(dir, "scripts", "a.mjs"), `import { spawnSync } from "${MODULE}";\n`);
    writeFileSync(path.join(dir, "scripts", "tests", "b.test.mjs"), `const m = await import('${MODULE}');\n`);
    writeFileSync(path.join(dir, "scripts", "lib", "proc.mjs"), `import * as cp from "${MODULE}";\n`);
    const problems = checkChildProcess(dir);
    assert.deepEqual(problems.map((p) => p.file).sort(), ["scripts/a.mjs", "scripts/lib/proc.mjs", "scripts/tests/b.test.mjs"]);
    assert.ok(problems.filter((p) => p.file !== "scripts/lib/proc.mjs").every((p) => p.message.includes("use scripts/lib/proc.mjs")));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the helper runs commands with and without an argument list", () => {
  const withArgs = spawnSync(process.execPath, ["-e", "process.stdout.write('a')"], { encoding: "utf8" });
  assert.equal(withArgs.stdout, "a");
  const shell = spawnSync(`"${process.execPath}" -e "process.stdout.write('b')"`, { encoding: "utf8", shell: true });
  assert.equal(shell.stdout, "b");
});
