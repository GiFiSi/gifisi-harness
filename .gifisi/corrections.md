# Corrections for gifisi-harness

Each row pairs a rule learned from a real mistake with what enforces it. Fix a mistake class at the highest tier that works: architecture, then a lint or test, then text. Text is the last rung and only for judgment calls.

| Rule | Enforced by | Tier | Evidence |
|---|---|---|---|
| A hook registered by the installer ships only with a test of the installed copy and a real-session observation | `scripts/lib/hook-checks.mjs` in `validate-harness` | 2 Lint/Test | The Codex gate passed unit tests and never ran in a real agent (PR #11) |
| A merge or publish needs a recorded verify pass first | `log-decision --check` and `autonomy.mjs publish` | 2 Lint/Test | PR #13 merged before its CI ran |
| Merge without asking only through `autonomy.mjs publish` | Router Publishing rule and `scripts/tests/autonomy.test.mjs` | 1 Architecture | `gh pr merge --auto` merged PR #13 at once |
| A design that touches permissions, security, user data or money goes through interrogate before the PR | Feature playbook step 2 and this row | 3 Text | The publish grant and the summary log shipped without a stress test; the shared log then leaked into other chats (PR #13) |
| A reply or status update is not a new task | The gate's no-route message, `scripts/tests/gate.test.mjs` | 2 Lint/Test | "Nem precisei colocar nada, passou direto" led to an unrequested retry |
