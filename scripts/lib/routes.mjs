// The one place routes are read. The gate, the classifier, the router renderer and the
// validator all call loadRoutes, so they always see the same routes.
import { readFileSync } from "node:fs";
import path from "node:path";
import { CORE, HARNESS_ROOT } from "./paths.mjs";

export function loadRoutes(root = HARNESS_ROOT) {
  return JSON.parse(readFileSync(path.join(root, CORE, "harness", "routes.json"), "utf8"));
}
