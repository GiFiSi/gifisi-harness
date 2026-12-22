// Unit tests for scripts/lib/routes.mjs: one loader is the only place routes are read.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { loadRoutes } from "../lib/routes.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

// Files that name routes.json only to copy, check or describe the file, never to route with it.
const FILE_LEVEL = new Set([
  "scripts/lib/routes.mjs",
  "scripts/sync-harnesses.mjs",
  "scripts/validate-project.mjs",
  "scripts/check-install.mjs",
  "scripts/smoke/steps.mjs",
]);

function scriptFiles(dir, rel = "scripts") {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.name === "tests" || entry.name === "node_modules") return [];
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) return scriptFiles(abs, `${rel}/${entry.name}`);
    return entry.name.endsWith(".mjs") ? [`${rel}/${entry.name}`] : [];
  });
}

test("no script reads routes.json except the shared loader", () => {
  const readers = scriptFiles(path.join(ROOT, "scripts"))
    .filter((rel) => !FILE_LEVEL.has(rel))
    .filter((rel) => readFileSync(path.join(ROOT, rel), "utf8").split("\n").some((line) => /routes\.json/.test(line) && /read|json\(/i.test(line) && !/^\s*\/\//.test(line)));
  assert.deepEqual(readers, [], "read routes with loadRoutes() from scripts/lib/routes.mjs so the gate, classifier, renderer and validator cannot drift");
});

test("loadRoutes returns the core routes and fallback", () => {
  const data = loadRoutes(ROOT);
  const core = JSON.parse(readFileSync(path.join(ROOT, "core", "harness", "routes.json"), "utf8"));
  assert.equal(data.fallback, core.fallback);
  assert.deepEqual(data.routes.map((r) => r.id).slice(0, core.routes.length), core.routes.map((r) => r.id));
});
