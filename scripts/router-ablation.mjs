#!/usr/bin/env node
// Ablation: always-on router vs on-demand stub vs no prose, on the largest local repertoire.
// Usage: node scripts/router-ablation.mjs [--json]
// What this proves offline: context cost per session and which guidance each variant still
// carries, plus classifier route accuracy on every labelled case in the repo (labels +
// holdout + golden prompts). What it cannot prove: model behavior with less prose. That
// needs live sessions per variant; until then the behavior delta is inconclusive and the
// always-on router stays, because its cost is measured and bounded (manifest limits).
import { readFileSync } from "node:fs";
import path from "node:path";
import { HARNESS_ROOT, isMain } from "./lib/paths.mjs";
import { renderBlock } from "./lib/managed-blocks.mjs";
import { classify } from "./classify-task.mjs";
import { loadRoutes } from "./lib/routes.mjs";

const readJson = (rel) => JSON.parse(readFileSync(path.join(HARNESS_ROOT, rel), "utf8"));

// The on-demand stub: classification header rule + routes table only; everything else
// (done predicate, principles index, correction ladder, autonomy) loads when touched.
export function stubOf(block) {
  const lines = block.split("\n");
  const cut = lines.findIndex((l) => l.startsWith("## 3."));
  if (cut === -1) throw new Error('router block has no "## 3." heading; cannot cut the on-demand stub (heading renamed?)');
  return lines.slice(0, cut).join("\n");
}

const FEATURES = [
  ["header rule", /\[GIFISI-HARNESS\] Task Type/],
  ["routes table", /\| Task type \| Signals/],
  ["done predicate", /Done Predicate/],
  ["principles index", /prove-it-works/],
  ["correction ladder (5 tiers)", /Types \/ architecture[\s\S]*Lint or test[\s\S]*Hook or gate[\s\S]*\*\*Text\.\*\*[\s\S]*Remove duplicated prose/],
  ["decision trail", /decisions\.tsv/],
  ["autonomy limits", /## 8\. Autonomy/],
];

export function variant(name, text) {
  return {
    name,
    chars: text.length,
    lines: text ? text.split("\n").length : 0,
    estTokens: Math.round(text.length / 4),
    features: Object.fromEntries(FEATURES.map(([label, re]) => [label, re.test(text)])),
  };
}

export function allCases() {
  const cases = [];
  for (const file of ["labels.json", "holdout.json"]) {
    for (const c of readJson(`tests/fixtures/routing/${file}`).cases) {
      cases.push({ prompt: c.file ? readFileSync(path.join(HARNESS_ROOT, "tests/fixtures/routing", c.file), "utf8") : c.prompt, label: c.label, accept: c.accept ?? [] });
    }
  }
  for (const p of readJson("core/harness/golden-prompts.json").prompts) {
    if (p.route) cases.push({ prompt: p.prompt, label: p.route, accept: [] });
  }
  return cases;
}

export function accuracy(cases = allCases(), routes = loadRoutes(HARNESS_ROOT)) {
  if (!cases.length) throw new Error("no labelled routing cases; accuracy would divide by zero (fixtures missing?)");
  let strict = 0, lenient = 0;
  for (const c of cases) {
    const top = classify(c.prompt, routes)[0];
    const got = top.score === 0 ? "none" : top.id.includes(".") ? top.id.split(".")[0] : top.id;
    if (got === c.label) strict++;
    if (got === c.label || c.accept.includes(got)) lenient++;
  }
  return { cases: cases.length, strict, lenient, strictPct: +(100 * strict / cases.length).toFixed(1), lenientPct: +(100 * lenient / cases.length).toFixed(1) };
}

export function ablation() {
  const block = renderBlock("", HARNESS_ROOT);
  return {
    variants: [variant("always-on (shipped)", block), variant("on-demand stub", stubOf(block)), variant("no prose", "")],
    classifier: accuracy(),
    behaviorDelta: "inconclusive offline: needs live sessions per variant; cost and coverage above are measured",
  };
}

if (isMain(import.meta.url)) {
  const result = ablation();
  if (process.argv.includes("--json")) console.log(JSON.stringify(result, null, 2));
  else {
    for (const v of result.variants) {
      const kept = Object.entries(v.features).filter(([, ok]) => ok).map(([label]) => label).join(", ") || "none";
      console.log(`${v.name}: ${v.chars} chars, ${v.lines} lines, ~${v.estTokens} tokens/session; carries: ${kept}`);
    }
    const c = result.classifier;
    console.log(`classifier on ${c.cases} labelled cases: strict ${c.strict} (${c.strictPct}%), lenient ${c.lenient} (${c.lenientPct}%)`);
    console.log(`behavior delta: ${result.behaviorDelta}`);
  }
}
