// The one place routes are read. The gate, the classifier, the router renderer and the
// validator all call loadRoutes, so they always see the same routes.
import { readFileSync } from "node:fs";
import path from "node:path";
import { CORE, HARNESS_ROOT } from "./paths.mjs";
import { packRoutes, routablePacks } from "./packs.mjs";

// Core routes, then the routes of every pack. Core comes first, so on an equal score at the same
// position core wins. { packs: false } gives core only (the router table renders core only).
export function loadRoutes(root = HARNESS_ROOT, { packs = true } = {}) {
  const core = JSON.parse(readFileSync(path.join(root, CORE, "harness", "routes.json"), "utf8"));
  if (!packs) return core;
  return { ...core, routes: [...core.routes, ...routablePacks(root).flatMap((name) => packRoutes(root, name))] };
}
