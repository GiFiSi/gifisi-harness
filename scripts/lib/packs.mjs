// Packs: areas outside core, each a data-only folder core/packs/<name>/ with a pack.json.
// The user never picks a pack: every pack is available and the gate picks one from the request.
// Names inside a pack are namespaced outside it: route <pack>.<id>, playbook <pack>/<name>,
// skill <pack>/<name>. A bare skill name is a core skill.
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { CORE } from "./paths.mjs";

export const packsDir = (root) => path.join(root, CORE, "packs");

export function packNames(root) {
  const dir = packsDir(root);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => statSync(path.join(dir, name)).isDirectory() && existsSync(path.join(dir, name, "pack.json")))
    .sort();
}

// An installed home records a hash per pack in this file. There, only recorded packs whose files
// still match are routable, so a stale, half-removed or stray pack is never used. A source
// checkout has no lock and routes every pack.
export const LOCK_FILE = "packs.lock.json";

function filesUnder(dir, rel = "") {
  return readdirSync(path.join(dir, rel), { withFileTypes: true }).flatMap((entry) => {
    const child = rel ? `${rel}/${entry.name}` : entry.name;
    return entry.isDirectory() ? filesUnder(dir, child) : [child];
  });
}

// sha256 over every file's relative path and bytes, in sorted order.
export function packHash(dir) {
  const hash = createHash("sha256");
  for (const rel of filesUnder(dir).sort()) hash.update(`${rel}\0`).update(readFileSync(path.join(dir, rel))).update("\0");
  return hash.digest("hex");
}

export function renderLock(root) {
  const packs = Object.fromEntries(packNames(root).map((name) => [name, packHash(path.join(packsDir(root), name))]));
  return `${JSON.stringify({ packs }, null, 2)}\n`;
}

function readLock(root) {
  const file = path.join(root, LOCK_FILE);
  if (!existsSync(file)) return null;
  try {
    return JSON.parse(readFileSync(file, "utf8")).packs ?? {};
  } catch {
    return {};
  }
}

export function routablePacks(root) {
  const lock = readLock(root);
  if (!lock) return packNames(root);
  return packNames(root).filter((name) => lock[name] && packHash(path.join(packsDir(root), name)) === lock[name]);
}

export function readPack(root, name) {
  return JSON.parse(readFileSync(path.join(packsDir(root), name, "pack.json"), "utf8"));
}

export function packRoutes(root, name) {
  return readPack(root, name).routes.map((route) => ({
    ...route,
    id: `${name}.${route.id}`,
    playbook: `${name}/${route.playbook}`,
    pack: name,
  }));
}

// Harness-home-relative paths of a route's playbook and skills.
export function playbookPath(playbook) {
  const [pack, name] = playbook.includes("/") ? playbook.split("/") : [null, playbook];
  return pack ? `${CORE}/packs/${pack}/playbooks/${name}.md` : `${CORE}/playbooks/${name}.md`;
}

export function skillPath(skill) {
  const [pack, name] = skill.includes("/") ? skill.split("/") : [null, skill];
  return pack ? `${CORE}/packs/${pack}/skills/${name}/SKILL.md` : `${CORE}/skills/${name}/SKILL.md`;
}

export function playbookTitle(root, playbook, manifest) {
  if (!playbook.includes("/")) return manifest.playbooks.find((p) => p.name === playbook)?.title ?? playbook;
  const [pack, name] = playbook.split("/");
  return readPack(root, pack).playbooks.find((p) => p.name === name)?.title ?? name;
}
