// Every hook the installer registers in an agent's settings must be declared in the manifest's
// registeredHooks with a test that runs the installed copy and a pointer to a real agent session
// where it was seen working. The deleted Codex gate passed its unit tests and never ran in a real
// agent; this check makes that state impossible to ship again.
import { claudeHooks } from "./hook-registry.mjs";

export function registeredScripts(wanted = claudeHooks("HOME/")) {
  const scripts = new Set();
  for (const groups of Object.values(wanted)) {
    for (const group of groups) {
      for (const hook of group.hooks ?? []) {
        const match = /scripts\/([\w.-]+\.mjs)/.exec(hook.command ?? "");
        if (match) scripts.add(match[1]);
      }
    }
  }
  return [...scripts].sort();
}

// Returns a list of problems; empty means every registered hook is declared and proven.
export function checkRegisteredHooks({ declared = [], registered = registeredScripts(), testsText = "" }) {
  const problems = [];
  const byScript = new Map(declared.map((entry) => [entry.script, entry]));
  for (const script of registered) {
    const entry = byScript.get(script);
    if (!entry) {
      problems.push(`hook script ${script} is registered by the installer but not declared in manifest registeredHooks; add it with a test and a real-session observation`);
      continue;
    }
    if (!entry.test || !testsText.includes(`test("${entry.test}"`)) problems.push(`registeredHooks ${script}: test "${entry.test ?? ""}" not found in scripts/tests`);
    if (!entry.observed || !String(entry.observed).trim()) problems.push(`registeredHooks ${script}: "observed" must point at a real agent session where the hook ran`);
  }
  for (const script of byScript.keys()) {
    if (!registered.includes(script)) problems.push(`registeredHooks declares ${script}, which the installer no longer registers; remove it`);
  }
  return problems;
}
