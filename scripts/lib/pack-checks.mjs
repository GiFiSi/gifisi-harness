// Checks a pack must pass before the validator accepts it. A pack is data only, namespaced, and
// proves its own routing with golden prompts, so a broken pack fails on its own and core is never
// edited to reject it.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { classify } from "../classify-task.mjs";
import { numberedItems, parseFrontmatter, sections } from "./frontmatter.mjs";
import { CORE } from "./paths.mjs";
import { packsDir } from "./packs.mjs";
import { loadRoutes } from "./routes.mjs";

const PLAYBOOK_SECTIONS = ["When to use", "Done Predicate", "Steps", "Step notes", "Reply", "Source"];
const SKILL_SECTIONS = ["When to use", "Procedure", "Output", "Source"];

function filesUnder(dir, rel = "") {
  return readdirSync(path.join(dir, rel), { withFileTypes: true }).flatMap((entry) => {
    const child = rel ? `${rel}/${entry.name}` : entry.name;
    return entry.isDirectory() ? filesUnder(dir, child) : [child];
  });
}

const dirsIn = (dir) => (existsSync(dir) ? readdirSync(dir).filter((d) => statSync(path.join(dir, d)).isDirectory()) : []);
const mdIn = (dir) => (existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".md")).map((f) => f.slice(0, -3)) : []);

function sameSet(problem, label, actual, declared) {
  for (const name of declared) if (!actual.includes(name)) problem(`${label} "${name}" is declared but has no file`);
  for (const name of actual) if (!declared.includes(name)) problem(`${label} "${name}" has a file but is not declared in pack.json`);
}

function checkSections(problem, file, body, required) {
  const found = sections(body);
  for (const heading of required) if (!found.get(heading)) problem(`${file}: missing or empty section "## ${heading}"`);
  return found;
}

export function checkPack(root, name) {
  const problems = [];
  const problem = (text) => problems.push(`core/packs/${name}: ${text}`);
  const dir = path.join(packsDir(root), name);
  const manifest = JSON.parse(readFileSync(path.join(root, CORE, "harness", "manifest.json"), "utf8"));
  const core = loadRoutes(root, { packs: false });

  // Risk 2: a pack is text the agent reads, never code it runs.
  for (const rel of filesUnder(dir)) if (!/\.(md|json)$/.test(rel)) problem(`${rel}: only .md and .json files are allowed in a pack`);

  let pack;
  try {
    pack = JSON.parse(readFileSync(path.join(dir, "pack.json"), "utf8"));
  } catch (error) {
    problem(`pack.json is not valid JSON: ${error.message}`);
    return problems;
  }
  if (pack.name !== name) problem(`pack.json name "${pack.name}" must equal the folder name`);
  if (pack.contract !== 1) problem("pack.json contract must be 1");
  for (const key of ["title", "summary"]) if (typeof pack[key] !== "string" || !pack[key]) problem(`pack.json needs a ${key}`);
  for (const key of ["routes", "playbooks", "skills", "goldenPrompts"]) if (!Array.isArray(pack[key])) problem(`pack.json needs a ${key} list`);
  if (problems.length) return problems;
  if (!pack.routes.length) problem("pack.json needs at least one route");

  const playbooks = pack.playbooks.map((p) => p.name);
  const skills = pack.skills.map((s) => s.name);
  sameSet(problem, "playbook", mdIn(path.join(dir, "playbooks")), playbooks);
  sameSet(problem, "skill", dirsIn(path.join(dir, "skills")), skills);
  const coreSkills = new Set(manifest.skills.map((s) => s.name));
  const principles = new Set(manifest.principles.map((p) => p.name));
  const skillRef = (ref) => (ref.startsWith(`${name}/`) ? skills.includes(ref.slice(name.length + 1)) : !ref.includes("/") && coreSkills.has(ref));

  for (const entry of pack.playbooks) {
    const file = `playbooks/${entry.name}.md`;
    if (!existsSync(path.join(dir, file))) continue;
    const { data, body } = parseFrontmatter(readFileSync(path.join(dir, file), "utf8"));
    if (!data) { problem(`${file}: missing frontmatter`); continue; }
    if (data.name !== entry.name) problem(`${file}: name must be "${entry.name}"`);
    if (data.title !== entry.title) problem(`${file}: title must be "${entry.title}"`);
    if (!data.summary) problem(`${file}: frontmatter summary is required`);
    for (const ref of data.skills ?? []) if (!skillRef(ref)) problem(`${file}: unknown skill "${ref}" (use a core skill or ${name}/<skill>)`);
    for (const ref of data.principles ?? []) if (!principles.has(ref)) problem(`${file}: unknown principle "${ref}"`);
    const steps = numberedItems(checkSections(problem, file, body, PLAYBOOK_SECTIONS).get("Steps") ?? "");
    if (steps.length < 3 || steps.length > 12) problem(`${file}: Steps needs 3-12 numbered items, found ${steps.length}`);
    steps.forEach((step, i) => step.length > 320 && problem(`${file}: step ${i + 1} is ${step.length} chars (max 320)`));
  }

  for (const skill of skills) {
    const file = `skills/${skill}/SKILL.md`;
    if (!existsSync(path.join(dir, file))) { problem(`${file} is missing`); continue; }
    const { data, body } = parseFrontmatter(readFileSync(path.join(dir, file), "utf8"));
    if (!data) { problem(`${file}: missing frontmatter`); continue; }
    if (data.name !== skill) problem(`${file}: name must be "${skill}"`);
    if (!data.description || data.description.length > 400) problem(`${file}: description must be 1-400 characters`);
    if (numberedItems(checkSections(problem, file, body, SKILL_SECTIONS).get("Procedure") ?? "").length < 3) problem(`${file}: Procedure needs at least 3 numbered steps`);
  }

  // Risk 1: a pack may not take over ordinary work by copying a core signal.
  const coreSignals = new Set(core.routes.flatMap((r) => r.signals.map((s) => s.toLowerCase())));
  const ids = new Set();
  for (const route of pack.routes) {
    if (ids.has(route.id)) problem(`duplicate route id ${route.id}`);
    ids.add(route.id);
    if (!route.taskType || !route.signals?.length) problem(`route ${route.id} needs taskType and signals`);
    if (!playbooks.includes(route.playbook)) problem(`route ${route.id} uses undeclared playbook ${route.playbook}`);
    for (const ref of route.skills ?? []) if (!skillRef(ref)) problem(`route ${route.id} uses unknown skill "${ref}"`);
    for (const signal of route.signals ?? []) if (coreSignals.has(signal.toLowerCase())) problem(`route ${route.id}: signal "${signal}" repeats a core signal; use a phrase specific to this area`);
  }

  // Golden prompts prove the routing with every pack present, including prompts that must not reach it.
  const all = loadRoutes(root);
  const routeIds = new Set([...ids].map((id) => `${name}.${id}`));
  if (!pack.goldenPrompts.some((g) => g.route)) problem("goldenPrompts needs at least one prompt with route");
  if (!pack.goldenPrompts.some((g) => g.notRoute)) problem("goldenPrompts needs at least one prompt with notRoute (a message this pack must not take)");
  for (const golden of pack.goldenPrompts) {
    const top = classify(golden.prompt, all)[0];
    const got = top.score > 0 ? top.id : "none";
    const label = JSON.stringify(golden.prompt.slice(0, 80));
    if (golden.route && !routeIds.has(golden.route)) problem(`golden ${label}: route ${golden.route} is not a route of this pack`);
    else if (golden.route && got !== golden.route) problem(`golden ${label} routes to ${got}, want ${golden.route}`);
    if (golden.notRoute && got === golden.notRoute) problem(`golden ${label} routes to ${got}, which it must not`);
  }
  return problems;
}
