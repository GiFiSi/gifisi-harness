// Measure routing designs on the frozen golden set. Usage: node measure.mjs <repo>
import { readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const repo = process.argv[2];
const { classify, ownText } = await import(pathToFileURL(path.join(repo, "scripts", "classify-task.mjs")).href);
const { gateMessage } = await import(pathToFileURL(path.join(repo, "scripts", "harness-gate.mjs")).href);
const routes = JSON.parse(readFileSync(path.join(repo, "core", "harness", "routes.json"), "utf8"));
const labels = JSON.parse(readFileSync(path.join(here, process.argv[3] ?? "labels.json"), "utf8"));
const pack = JSON.parse(readFileSync(path.join(here, process.argv[4] ?? "servidor-index.json"), "utf8"));
const cases = labels.cases.map((c) => ({ ...c, prompt: c.file ? readFileSync(path.join(here, c.file), "utf8") : c.prompt }));

const fold = (s) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
const tokens = (s) => new Set(fold(s).match(/[a-z0-9]{5,}/g) ?? []);
const packRoute = { id: "servidor", taskType: "Servidor", playbook: "servidor/revisao", skills: [], signals: pack.keywords };
const weak = (top, second) => top.score === 1 && top.matched.length === 1 && !(second && second.score > 0);

// B0: production today, core only.
const B0 = (p) => { const r = classify(p, routes); return r[0].score > 0 ? r[0].id : "none"; };
// K: pack keywords merged as ordinary signals (a pack route row).
const K = (p) => { const r = classify(p, { ...routes, routes: [...routes.routes, packRoute] }); return r[0].score > 0 ? r[0].id : "none"; };
// G: gate index lookup. Core first; the pack index (keywords) wins when it scores higher;
// a single weak core word with no runner-up does not force a route.
function packScore(p, withSummary) {
  const hit = classify(p, { fallback: "servidor", routes: [packRoute] })[0].score;
  if (!withSummary) return hit;
  const own = tokens(ownText(p));
  const overlap = [...tokens(pack.summary)].filter((t) => own.has(t)).length;
  return hit + (overlap >= 2 ? overlap / 2 : 0);
}
function indexed(p, withSummary) {
  const r = classify(p, routes);
  const ps = packScore(p, withSummary);
  if (ps > 0 && ps >= r[0].score) return "servidor";
  if (r[0].score === 0 || weak(r[0], r[1])) return "none";
  return r[0].id;
}
const G = (p) => indexed(p, false);
const S = (p) => indexed(p, true);

// KD (designed after the first run): K, but one single-word hit inside a long message (over 40
// words of the user's own text) is too thin to force a route; with no other hit it is "none".
const LONG = 40;
function KD(p) {
  const r = classify(p, { ...routes, routes: [...routes.routes, packRoute] });
  if (r[0].score === 0) return "none";
  const words = ownText(p).split(/\s+/).filter(Boolean).length;
  if (words > LONG && weak(r[0], r[1])) return "none";
  return r[0].id;
}
const designs = { B0, K, G, S, KD };
const report = {};
for (const [name, route] of Object.entries(designs)) {
  let strict = 0, lenient = 0, falseRoutes = 0, misses = 0;
  const wrong = [];
  for (const c of cases) {
    const got = route(c.prompt);
    const ok = [c.label, ...(c.accept ?? [])];
    if (got === c.label) strict++;
    if (ok.includes(got)) lenient++;
    else if (got === "none") misses++;
    else { falseRoutes++; wrong.push(`${got} <- ${c.label}: ${(c.file ?? c.prompt).slice(0, 60)}`); }
    if (!ok.includes(got) && got === "none") wrong.push(`MISS none <- ${c.label}: ${(c.file ?? c.prompt).slice(0, 60)}`);
  }
  report[name] = { n: cases.length, strict, lenient, falseRoutes, misses, wrong };
}
// Extra tokens per turn: gate text the agent reads. Index lookup runs in code, so its cost is
// the pack line only when a pack is chosen; an agent-read index would cost the whole index.
const gateChars = cases.map((c) => gateMessage(c.prompt, { cwd: repo }).length);
report.tokens = {
  gateAvgTokens: Math.round(gateChars.reduce((a, b) => a + b, 0) / gateChars.length / 4),
  packIndexEntryTokens: Math.round(JSON.stringify(pack).length / 4),
  agentReadIndexAt300Skills: Math.round((JSON.stringify(pack).length / 4) * 30),
};
console.log(JSON.stringify(report, null, 1));
