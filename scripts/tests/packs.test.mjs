// Packs: data-only areas under core/packs/<name>/, chosen by the gate from the request.
// Each test reproduces one risk from .gifisi/plans/u6-pack-architecture.md before its guard.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { checkPack } from "../lib/pack-checks.mjs";
import { loadRoutes } from "../lib/routes.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const SYNC = path.join(ROOT, "scripts", "sync-harnesses.mjs");
const manifest = JSON.parse(readFileSync(path.join(ROOT, "core", "harness", "manifest.json"), "utf8"));
const node = (...args) => spawnSync(process.execPath, args, { encoding: "utf8" });

const PLAYBOOK = (name, title) => `---
name: ${name}
title: ${title}
summary: A fixture playbook for pack tests.
skills: [how]
principles: [prove-it-works]
---

# ${title}

${"Fixture text that keeps the body long enough for the validator. ".repeat(12)}

## When to use

- Only in tests.

## Done Predicate

The fixture area task shows its expected result on the fixture surface.

## Steps

1. Read the fixture.
2. Do the fixture work.
3. Check the fixture result.

## Step notes

Nothing to add.

## Reply

- The fixture result.

## Source

- Written for gifisi-harness tests.
`;

const SKILL = (name) => `---
name: ${name}
description: A fixture skill for pack tests.
origin: gifisi
---

# Fixture skill

${"Fixture text that keeps the body long enough for the validator. ".repeat(8)}

## When to use

- Only in tests.

## Procedure

1. One.
2. Two.
3. Three.

## Output

The fixture output.

## Source

Written for gifisi-harness tests.
`;

// A pack whose playbook is deliberately named like a core playbook (risk 6).
function packFiles(name = "fx", { signals = ["fixture area"], extra = {} } = {}) {
  const pack = {
    name,
    contract: 1,
    title: "Fixture",
    summary: "A fixture area used only by tests.",
    routes: [{ id: "work", taskType: "Fixture work", playbook: "feature", skills: [`${name}/fixture-skill`, "how"], signals }],
    playbooks: [{ name: "feature", title: "Fixture feature" }],
    skills: [{ name: "fixture-skill", title: "Fixture skill" }],
    goldenPrompts: [
      { prompt: "please do the fixture area work now", route: `${name}.work` },
      { prompt: "add coupon support", notRoute: `${name}.work` },
    ],
  };
  return {
    "pack.json": JSON.stringify(pack, null, 2),
    "playbooks/feature.md": PLAYBOOK("feature", "Fixture feature"),
    "skills/fixture-skill/SKILL.md": SKILL("fixture-skill"),
    ...extra,
  };
}

function writePack(root, name, files) {
  for (const [rel, text] of Object.entries(files)) {
    const abs = path.join(root, "core", "packs", name, rel);
    mkdirSync(path.dirname(abs), { recursive: true });
    writeFileSync(abs, text);
  }
}

// A copy of the tracked harness (what a source checkout holds) plus the given packs.
function harness(t, packs = { fx: packFiles() }) {
  const root = mkdtempSync(path.join(os.tmpdir(), "gifisi-packs-"));
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));
  const files = spawnSync("git", ["-C", ROOT, "ls-files", "--cached", "--others", "--exclude-standard"], { encoding: "utf8" }).stdout.split("\n").filter(Boolean);
  for (const rel of files.filter((f) => f.startsWith("core/") || f.startsWith("scripts/") || ["LICENSE", "docs/THIRD_PARTY_NOTICES.md"].includes(f))) {
    mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    copyFileSync(path.join(ROOT, rel), path.join(root, rel));
  }
  for (const [name, files] of Object.entries(packs)) writePack(root, name, files);
  return root;
}

const gate = (root, prompt) =>
  spawnSync(process.execPath, [path.join(root, "scripts", "harness-gate.mjs")], { input: JSON.stringify({ prompt, cwd: root }), encoding: "utf8", env: { ...process.env, GIFISI_UPDATE_CHECK: "0" } }).stdout;
const classifyCli = (root, prompt) => node(path.join(root, "scripts", "classify-task.mjs"), prompt).stdout;

// Risk 3 (router cap): packs add no router rows; agents without the gate get one generic line.
test("the router tells agents without the gate that classify-task searches the area packs, within the size cap", () => {
  const router = node(SYNC, "--print-router", "project").stdout;
  assert.match(router, /area packs/);
  assert.ok(router.length <= manifest.routerMaxChars, `project router is ${router.length} characters (max ${manifest.routerMaxChars})`);
});

test("adding packs adds no router text", (t) => {
  const root = harness(t, { fx: packFiles(), fy: packFiles("fy", { signals: ["other fixture"] }) });
  const before = node(SYNC, "--print-router", "project").stdout;
  const after = node(path.join(root, "scripts", "sync-harnesses.mjs"), "--print-router", "project").stdout;
  assert.equal(after, before);
});

// Risk 6 (shadowing): a pack playbook named like a core one loads from the pack, and core is untouched.
test("a pack route loads its own playbook and skills, never the core file with the same name", (t) => {
  const root = harness(t);
  const out = gate(root, "please do the fixture area work now");
  assert.match(out, /Task Type: Fixture work \| Playbook: Fixture feature/);
  assert.match(out, /core\/packs\/fx\/playbooks\/feature\.md/);
  assert.match(out, /core\/packs\/fx\/skills\/fixture-skill\/SKILL\.md/);
  assert.match(out, /The fixture area task shows its expected result/);
  const core = gate(root, "add coupon support");
  assert.match(core, /Load: .*core\/playbooks\/feature\.md/);
  assert.doesNotMatch(core, /core\/packs\//);
});

// Risk 5 (read-site drift): the gate and the classifier CLI give the same header for a pack prompt.
test("the gate and classify-task agree on a pack prompt", (t) => {
  const root = harness(t);
  const header = (text) => text.split("\n").find((line) => line.startsWith("[GIFISI-HARNESS]"));
  assert.equal(header(gate(root, "please do the fixture area work now")), header(classifyCli(root, "please do the fixture area work now")));
});

// Risk 4 (stale) and risk 7 (leftovers): an installed home routes only to packs whose files match
// the hash recorded at install; a folder the install did not record is never used.
test("an installed pack whose files changed, or a pack folder the install did not record, is never routed to", (t) => {
  const source = harness(t);
  const home = mkdtempSync(path.join(os.tmpdir(), "gifisi-packs-home-"));
  t.after(() => rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));
  assert.equal(node(path.join(source, "scripts", "sync-harnesses.mjs"), "--global", "--home", home).status, 0);
  const installed = path.join(home, ".gifisi-harness");
  const ids = () => loadRoutes(installed).routes.map((r) => r.id);
  assert.ok(ids().includes("fx.work"), "a freshly installed pack is routable");

  writeFileSync(path.join(installed, "core", "packs", "fx", "playbooks", "feature.md"), "stale\n");
  assert.ok(!ids().includes("fx.work"), "a pack whose files no longer match its recorded hash is not routable");

  writePack(installed, "ghost", packFiles("ghost", { signals: ["ghost area"] }));
  assert.ok(!ids().includes("ghost.work"), "a pack folder the install did not record is not routable");
});

// Risk 4 and 7, repair: the next install (also what the daily auto-update runs) puts it right.
test("the next install repairs a stale pack and a half-removed pack by itself", (t) => {
  const source = harness(t);
  const home = mkdtempSync(path.join(os.tmpdir(), "gifisi-packs-home-"));
  t.after(() => rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));
  const install = () => assert.equal(node(path.join(source, "scripts", "sync-harnesses.mjs"), "--global", "--home", home).status, 0);
  install();
  const installed = path.join(home, ".gifisi-harness");
  writeFileSync(path.join(installed, "core", "packs", "fx", "playbooks", "feature.md"), "stale\n");
  unlinkSync(path.join(installed, "core", "packs", "fx", "skills", "fixture-skill", "SKILL.md"));
  install();
  assert.ok(loadRoutes(installed).routes.some((r) => r.id === "fx.work"));

  rmSync(path.join(source, "core", "packs", "fx"), { recursive: true });
  install();
  assert.ok(!loadRoutes(installed).routes.some((r) => r.id === "fx.work"), "a pack removed from the source leaves no route");
});

// Risk 1 (signal hijack): a pack may not reuse a core signal word for word.
test("a pack signal identical to a core signal is rejected", (t) => {
  const root = harness(t, { fx: packFiles("fx", { signals: ["fixture area", "erro"] }) });
  assert.ok(checkPack(root, "fx").some((p) => /erro/.test(p) && /core signal/.test(p)));
});

// Risk 2 (instructions from outside): a pack is data only.
test("a pack with a script or any file other than markdown and json is rejected", (t) => {
  const root = harness(t, { fx: packFiles("fx", { extra: { "run.mjs": "console.log(1)\n", "notes.sh": "echo hi\n" } }) });
  const problems = checkPack(root, "fx");
  assert.ok(problems.some((p) => /run\.mjs/.test(p)));
  assert.ok(problems.some((p) => /notes\.sh/.test(p)));
});

test("a pack's golden prompts must route as declared and include a prompt that must not reach it", (t) => {
  const files = packFiles();
  const pack = JSON.parse(files["pack.json"]);
  pack.goldenPrompts = [{ prompt: "add coupon support", route: "fx.work" }];
  const root = harness(t, { fx: { ...files, "pack.json": JSON.stringify(pack) } });
  const problems = checkPack(root, "fx");
  assert.ok(problems.some((p) => /add coupon support/.test(p)));
  assert.ok(problems.some((p) => /notRoute/.test(p)));
});

test("a valid pack passes every check", (t) => {
  const root = harness(t);
  assert.deepEqual(checkPack(root, "fx"), []);
});
