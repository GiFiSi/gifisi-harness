#!/usr/bin/env node
// Prove a test copy does not share state with production: compare the production config of a
// workflow, job or service with its test copy and list every state value they still share.
// Usage: node scripts/check-test-state.mjs <production.json> <test.json> [--key <name>]...
// State is a value under a key that names a cursor, continuation point, queue or output target
// (cursor, offset, lastId, staticData, webhook path, queue, chatId, sheet, folder, ...), or a value
// that is itself such a name, such as the key "orders_last_id" of a shared state table. Sharing a
// container (one table, one database) is fine when the row or key inside it differs.
// Exit 0 when nothing is shared, 1 when something is (paths only, never values), 2 on usage errors.
import { readFileSync } from "node:fs";
import { isMain } from "./lib/paths.mjs";

export const STATE_KEY = /cursor|offset|since|last_?(id|run|seen|sync|date|time|timestamp|processed)|continuation|checkpoint|watermark|page_?token|next_?token|static_?data|queue|topic|stream|channel|webhook|callback|output|target|destination|recipient|sheet|spreadsheet|chat_?id|bucket|folder|directory|file_?path/i;

const isObject = (value) => value !== null && typeof value === "object";

function leaves(value, prefix = [], out = []) {
  if (isObject(value)) {
    for (const [key, child] of Object.entries(value)) leaves(child, [...prefix, key], out);
  } else out.push([prefix, value]);
  return out;
}

const at = (value, keys) => keys.reduce((node, key) => (isObject(node) ? node[key] : undefined), value);

// Returns the dotted paths of state values the test copy shares with production.
// extraKeys: more key names to treat as state, compared literally and without case.
export function sharedState(production, test, extraKeys = []) {
  const extra = new Set(extraKeys.map((name) => String(name).toLowerCase()));
  const isState = (text) => STATE_KEY.test(text) || extra.has(text.toLowerCase());
  const shared = [];
  for (const [keys, value] of leaves(production)) {
    const named = keys.some(isState) || (typeof value === "string" && /^[\w.:-]+$/.test(value) && isState(value));
    if (!named) continue;
    if (value === null || value === "" || typeof value === "boolean") continue;
    if (at(test, keys) === value) shared.push(keys.join("."));
  }
  return shared;
}

function main(argv = process.argv.slice(2)) {
  const files = argv.filter((arg, i) => !arg.startsWith("--") && argv[i - 1] !== "--key");
  const extra = argv.flatMap((arg, i) => (arg === "--key" ? [argv[i + 1]] : []));
  if (files.length !== 2) {
    console.error("Usage: node scripts/check-test-state.mjs <production.json> <test.json> [--key <name>]...");
    return 2;
  }
  const [production, test] = files.map((file) => JSON.parse(readFileSync(file, "utf8")));
  // Extra key names are compared literally: a command-line value is never compiled as a pattern.
  const shared = sharedState(production, test, extra);
  for (const key of shared) console.log(`shared    ${key}`);
  console.log(shared.length ? `check-test-state: ${shared.length} state value(s) shared with production; give the test copy its own` : "check-test-state: no state shared with production");
  return shared.length ? 1 : 0;
}

if (isMain(import.meta.url)) process.exitCode = main();
