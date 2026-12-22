// Checks the hand-written script lists in core/harness/manifest.json against the files on disk.
// manifest.scripts must name every script file; projectScripts, the set a project install copies,
// must hold every file its scripts import, however deep, or the installed copy fails to start.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

const IMPORT = /\b(?:from|import)\s*\(?\s*["'](\.{1,2}\/[^"']+\.mjs)["']/g;

function scriptFiles(dir, prefix = "") {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.isDirectory()) return ["tests", "node_modules"].includes(entry.name) ? [] : scriptFiles(path.join(dir, entry.name), `${prefix}${entry.name}/`);
    return entry.name.endsWith(".mjs") ? [`${prefix}${entry.name}`] : [];
  });
}

function importsOf(scriptsDir, rel) {
  const file = path.join(scriptsDir, rel);
  if (!existsSync(file)) return [];
  const found = [...readFileSync(file, "utf8").matchAll(IMPORT)].map((m) => path.posix.normalize(path.posix.join(path.posix.dirname(rel), m[1])));
  return found.filter((target) => !target.startsWith(".."));
}

export function checkScriptLists(root, manifest) {
  const problems = [];
  const scriptsDir = path.join(root, "scripts");
  const onDisk = scriptFiles(scriptsDir);
  const listed = new Set(manifest.scripts);

  for (const rel of onDisk) if (!listed.has(rel)) problems.push(`scripts/${rel} is not in manifest.scripts; add it, or move the file out of scripts/`);
  for (const rel of manifest.scripts) if (!onDisk.includes(rel)) problems.push(`manifest.scripts lists scripts/${rel}, which does not exist`);

  const projectSet = new Set(manifest.projectScripts);
  const queue = [...manifest.projectScripts];
  const seen = new Set();
  while (queue.length) {
    const rel = queue.pop();
    if (seen.has(rel)) continue;
    seen.add(rel);
    for (const dep of importsOf(scriptsDir, rel)) {
      if (!projectSet.has(dep)) problems.push(`projectScripts is missing scripts/${dep}, imported by scripts/${rel}; a project install would not copy it`);
      queue.push(dep);
    }
  }
  return [...new Set(problems)];
}
