// Routing must not get worse on the real-prompt sets in .gifisi/evals/routing/. Raise a floor when
// a change improves it; never lower one to make a change pass.
import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const { loadCases, score } = await import(pathToFileURL(path.join(ROOT, "scripts", "fixtures", "routing", "measure.mjs")).href);

const FLOORS = {
  "labels.json": { strict: 30, falseRoutes: 1 },
  "holdout.json": { strict: 17, falseRoutes: 0 },
};

for (const [file, floor] of Object.entries(FLOORS)) {
  test(`routing on ${file} keeps at least ${floor.strict} exact routes and at most ${floor.falseRoutes} false routes`, () => {
    const result = score(loadCases(file));
    assert.ok(result.strict >= floor.strict, `exact routes fell to ${result.strict} (floor ${floor.strict}): ${result.wrong.join(" | ")}`);
    assert.ok(result.falseRoutes <= floor.falseRoutes, `false routes rose to ${result.falseRoutes} (max ${floor.falseRoutes}): ${result.wrong.join(" | ")}`);
  });
}
