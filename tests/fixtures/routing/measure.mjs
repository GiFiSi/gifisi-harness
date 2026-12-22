// Measure the shipped router on the real-prompt sets. Usage: node measure.mjs [labels.json|holdout.json]
// The design comparison that picked this router is frozen in RESULTS.md; the script that produced
// it is this file at commit 0e9e191. scripts/tests/routing-eval.test.mjs fails if accuracy drops.
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, "..", "..", "..");
const { classify } = await import(pathToFileURL(path.join(repo, "scripts", "classify-task.mjs")).href);
const { loadRoutes } = await import(pathToFileURL(path.join(repo, "scripts", "lib", "routes.mjs")).href);

export function loadCases(file) {
  const data = JSON.parse(readFileSync(path.join(here, file), "utf8"));
  return data.cases.map((c) => ({ ...c, prompt: c.file ? readFileSync(path.join(here, c.file), "utf8") : c.prompt }));
}

// The route the gate would use: the top route when it matched, otherwise "none". Pack route ids
// (<pack>.<id>) are scored by their pack name, which is how the sets label them.
export function shippedRoute(prompt, routes = loadRoutes(repo)) {
  const top = classify(prompt, routes)[0];
  if (top.score === 0) return "none";
  return top.id.includes(".") ? top.id.split(".")[0] : top.id;
}

export function score(cases, route = shippedRoute) {
  const result = { n: cases.length, strict: 0, lenient: 0, falseRoutes: 0, misses: 0, wrong: [] };
  for (const c of cases) {
    const got = route(c.prompt);
    const ok = [c.label, ...(c.accept ?? [])];
    if (got === c.label) result.strict++;
    if (ok.includes(got)) result.lenient++;
    else if (got === "none") { result.misses++; result.wrong.push(`miss: ${c.label} <- ${(c.file ?? c.prompt).slice(0, 60)}`); }
    else { result.falseRoutes++; result.wrong.push(`false: ${got} <- ${c.label}: ${(c.file ?? c.prompt).slice(0, 60)}`); }
  }
  return result;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log(JSON.stringify(score(loadCases(process.argv[2] ?? "labels.json")), null, 1));
}
