// Fails when a file under scripts/ (tests included) reaches the child process module directly
// instead of through scripts/lib/proc.mjs, which always passes windowsHide: true.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

const MODULE = new RegExp(`["'](?:node:)?${"child"}_process["']`);
const HELPER = "scripts/lib/proc.mjs";

function mjsFiles(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules") continue;
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) mjsFiles(abs, out);
    else if (entry.name.endsWith(".mjs")) out.push(abs);
  }
  return out;
}

export function checkChildProcess(root) {
  const problems = [];
  for (const abs of mjsFiles(path.join(root, "scripts"))) {
    const file = path.relative(root, abs).split(path.sep).join("/");
    const text = readFileSync(abs, "utf8");
    if (file === HELPER) {
      if (!/windowsHide: true/.test(text)) problems.push({ file, message: "the helper must set windowsHide: true on every call" });
      continue;
    }
    if (MODULE.test(text)) {
      problems.push({ file, message: "starts child processes directly, which flashes a console window on Windows; use scripts/lib/proc.mjs (spawnSync, spawn, execFileSync with windowsHide: true)" });
    }
  }
  return problems;
}
