// INSTALL.md is followed by an AI agent on someone else's machine, so every script it names
// must exist and ship with the global install, and the READMEs must point at it.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { globalEntries } from "../sync-harnesses.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const guide = readFileSync(path.join(ROOT, "INSTALL.md"), "utf8");

test("every script INSTALL.md runs from the installed copy ships with the global install", () => {
  const shipped = new Set(globalEntries().map((e) => e.rel));
  const used = [...guide.matchAll(/\.gifisi-harness\/(scripts\/[\w-]+\.mjs)/g)].map((m) => m[1]);
  assert.ok(used.length >= 2, "the guide should run installed scripts");
  for (const rel of used) assert.ok(shipped.has(rel), `${rel} is not in the global install`);
  assert.match(guide, /scripts\/sync-harnesses\.mjs" --global --hooks/);
});

test("the guide verifies, asks once about daily updates, and never makes the user type commands", () => {
  assert.match(guide, /writes=0/);
  assert.match(guide, /auto-update\.mjs" enable/);
  assert.match(guide, /install automatically, without you reviewing them/);
  assert.match(guide, /autonomy.mjs" grant publish/);
  assert.match(guide, /Things that cannot be undone, like deleting data or spending money, I will still ask first/);
  assert.match(guide, /do not ask the user to type commands/);
  assert.match(guide, /install it yourself; never hand this work to the user/);
  assert.match(guide, /When something fails, fix it yourself/);
  assert.doesNotMatch(guide, /show the error|stop and tell the user/i, "the guide must not hand errors to a non-technical user");
  assert.match(guide, /winget install --id OpenJS.NodeJS.LTS/);
});

test("the guide turns on backups without asking, says where they go, and removes the task on uninstall", () => {
  assert.match(guide, /Turn on backups; no question needed\.\*\* Run `node "\$HOME\/\.gifisi-harness\/scripts\/backup\.mjs" enable`/);
  assert.match(guide, /`gifisi-backups` folder of your OneDrive/);
  assert.match(guide, /If a project ever saved a password or key in its history, the copy keeps it too/);
  assert.match(guide, /## Remove[\s\S]*backup\.mjs" disable/);
});

test("both READMEs give the one-line install prompt", () => {
  for (const name of ["README.md", "README.pt-BR.md"]) {
    assert.match(readFileSync(path.join(ROOT, name), "utf8"), /https:\/\/github\.com\/GiFiSi\/gifisi-harness .*INSTALL\.md/, name);
  }
});
