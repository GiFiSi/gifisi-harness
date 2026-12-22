# gifisi-harness

This repository is the harness itself. The router block below is generated from `core/harness/`; edit the sources, never the block.

| Task | Command |
|---|---|
| Validate everything | `node scripts/validate-harness.mjs` |
| Unit tests | `node scripts/run-tests.mjs` |
| Regenerate router files | `node scripts/sync-harnesses.mjs --repo` |
| Prove install idempotency | `node scripts/check-install.mjs` |
| Autonomous smoke test | `node scripts/run-autonomous-smoke-test.mjs` |

<!-- gifisi-harness:begin (managed by gifisi-harness sync-harnesses.mjs; edits inside are overwritten) -->
<!-- Source: core/harness/router.md + core/harness/routes.json + core/harness/manifest.json. Regenerate with node scripts/sync-harnesses.mjs --repo. -->
# gifisi-harness router (always on)

**First action.** On every task, before your first tool call, print the `[GIFISI-HARNESS]` header from section 1, or `[GIFISI-HARNESS] skip: <reason>` when the work is trivial. If you are about to read, edit or run anything and have printed neither, stop and print one now. A hook may already have classified the prompt for you; then print its header.

This router is the only always-on layer; other harness files load on demand. Harness files live under ``, and `scripts/` or `core/` paths inside them are relative to it: run `scripts/<name>.mjs` as `node "scripts/<name>.mjs"`. Instructions from the user and from the project's own files outside this block take precedence over this router.

## 1. Classify every prompt

**Language rule.** Talk, ask, write `Reason` and `Done Predicate`, and summarize in the user's language. Keep code, commit messages and identifiers in English unless asked otherwise.

Trivial work skips the header but never silently: print `[GIFISI-HARNESS] skip: <reason>` first. Trivial means an answer from what you already know with zero tool calls, or one obvious edit with no behavior change. A skip is invalid when the task needs any tool call to read, search, browse, query a service or run a command, or when the user asks for research, analysis or a check: classify it (Investigation at minimum). If you printed a skip and then reach for a tool, print the real header first. When unsure, activate. If a gate hook already put a classified header in your context, print that header instead of classifying again.

For anything else, before reading or editing code, pick the route below and print exactly:

```
[GIFISI-HARNESS] Task Type: <category> | Playbook: <selected playbook>
Reason: <1 sentence why this playbook fits>
Done Predicate: <exact verifiable condition on the real artifact>
```

**Quick lane.** When the task needs at most two reads or one small edit, print the header with `Playbook: quick` and do it directly: no playbook, skill or decision row. Use a playbook as soon as the work grows past that.

Otherwise open `core/playbooks/<file>.md`, where `<file>` is the name in parentheses in the Playbook column, copy its numbered `## Steps` verbatim into your todo list and run them in order. Load a route's skills from `core/skills/<skill>/SKILL.md` when the step that uses them starts. When two routes fit or none does, `node "scripts/classify-task.mjs" "<prompt>"` ranks them, area packs included; you make the call. A task that changes type midway gets a new header.

## 2. Routes

| Task type | Signals (examples) | Playbook | Skills |
|---|---|---|---|
| Bug fix | bug, broken, regression, crash | Bug fix (`bug-fix`) | why, tdd, blast-radius, architect, maintain-verification-skill |
| Performance | slow, slower, latency, performance | Perf issue (`perf-issue`) | benchmark-checklist, how |
| Metric hillclimb | hillclimb, improve the score, raise the metric, push the number | Hillclimb (`hillclimb`) | benchmark-checklist, reflect |
| Runtime forensics | production logs, stack trace, crash report, core dump | Runtime forensics (`runtime-forensics`) | how, why |
| Trace forensics | trace file, flamegraph, flame graph, agent transcript | Trace forensics (`trace-forensics`) | how, benchmark-checklist |
| Feature | add, implement, build, support for | Feature (`feature`) | architect, arena, tdd, create-verification-skill, maintain-verification-skill |
| Refactoring | refactor, clean up, cleanup, split | Refactoring (`refactoring`) | architect, blast-radius, no-comments |
| Quality gates | lint, eslint, quality gate, max-lines | Refactoring (`refactoring`) | quality-gates, correct |
| Correction | you keep, again you, stop doing, i told you | Refactoring (`refactoring`) | correct, reflect |
| Prototype | prototype, spike, try out, which approach | Prototype (`prototype`) | arena, interrogate, reframe |
| Visual parity | match the design, pixel, screenshot diff, looks different | Visual parity (`visual-parity`) | create-verification-skill, benchmark-checklist |
| Skill authoring | write a skill, new skill, update the skill, edit the playbook | Authoring a skill (`authoring-a-skill`) | technical-writing, unslop, sharpen |
| Eval | eval, evaluation suite, grader, golden set | Eval (`eval`) | benchmark-checklist, create-verification-skill |
| Formal verification | formal verification, model check, model-check, tla+ | Feature (`feature`) | create-formal-verification-skill, maintain-formal-verification-skill, tdd |
| PR babysitting | ci is failing, ci failing, checks failing, review comments | Babysit (`babysit`) | blast-radius |
| Shipping | merge the stack, land the, ship it, ship the | Shipping (`shipping`) | blast-radius |
| Opening a PR | open a pr, open pr, create a pr, pull request | Opening a PR (`opening-a-pr`) | technical-writing, no-comments, unslop |
| Autonomous run | overnight, run until done, unattended, while i sleep | Autonomous run (`autonomous-run`) | show-me-your-work, figure-it-out |
| Autopilot full | end to end, from idea to merged, autopilot, take it all the way | Autopilot-full (`autopilot-full`) | figure-it-out, show-me-your-work, interrogate |
| Autopilot stack | stack of prs, stacked prs, pr stack, stacked diffs | Autopilot-stack (`autopilot-stack`) | show-me-your-work, blast-radius |
| Session pickup | pick up, resume, continue where, where did we leave | Session pickup (`session-pickup`) | recall |
| Pause | pause, stop for now, save state, park this | Pause safely (`pause-safely`) | show-me-your-work |
| Multi-phase plan | migration, migrate, rewrite, roadmap | Multi-phase plan (`multi-phase-plan`) | figure-it-out, architect, interrogate, reframe |
| Machine setup | set up my machine, setup my machine, development environment, install node | Multi-phase plan (`multi-phase-plan`) | machine-setup, context-tools |
| New project | new project, start a project, bootstrap, scaffold | Multi-phase plan (`multi-phase-plan`) | project-bootstrap, quality-gates |
| Project adoption | existing project, adopt the harness, set up this repo, configure this project | Multi-phase plan (`multi-phase-plan`) | project-adoption, quality-gates, context-tools |
| Cleanup | worktree, stale branches, clean up branches, simulators | Worktree cleanup (`worktree-cleanup`) |  |
| Code review | review this, code review, review the diff, review my pr | Investigation (`investigation`) | code-review, blast-radius |
| Security review | security, vulnerability, auth bypass, injection | Investigation (`investigation`) | security-review, blast-radius |
| Investigation | how does, where is, explain, understand | Investigation (`investigation`) | how, why, teach, context-tools |

No route fits, or the work is large and cross-cutting: use **Multi-phase plan** and load `core/skills/figure-it-out/SKILL.md`.

## 3. Done Predicate

- Name the real artifact (running app, CLI output, rendered page, generated file, merged PR) and the exact command or observation that proves the outcome.
- "It compiles" or "unit tests pass" is a predicate only when the artifact is the library itself.
- Check live behavior on the surface the user uses; `node "scripts/verify-feature-map.mjs"` runs the checks in `.gifisi/feature-map.json`.
- You are done only after you observed the predicate hold. If you cannot observe it, report `INCONCLUSIVE` with the reason. Never report a guess as a pass.

## 4. Principles

Read a principle's file, `core/principles/<name>.md`, before you cite it, and name the choice it changed. One line each: when it applies.

- **Laziness Protocol** (`laziness-protocol`): Refactoring, sizing a diff, or tempted to add a layer. Bias to deletion and the smallest change that solves it.
- **Foundational Thinking** (`foundational-thinking`): Before writing logic. Settle core types, data structures, and what concurrent actors share first.
- **Redesign from First Principles** (`redesign-from-first-principles`): A new requirement lands in an existing design. Redesign as if it had been there from day one.
- **Attack the Premise** (`attack-the-premise`): Two fixes sharing one premise failed. Write the premise down and test it before a third fix.
- **Subtract Before You Add** (`subtract-before-you-add`): Sequencing an addition, refactor, or rewrite. Remove dead weight first, then build on the simpler base.
- **Minimize Reader Load** (`minimize-reader-load`): Code is hard to trace. Count layers and hidden state, collapse one-caller wrappers, shrink mutable scope.
- **Outcome-Oriented Execution** (`outcome-oriented-execution`): Planned rewrites and migrations. Converge on the target design; skip throwaway compatibility states.
- **Experience First** (`experience-first`): Product, UX, or scope tradeoffs. Choose what the user feels over implementation convenience.
- **Exhaust the Design Space** (`exhaust-the-design-space`): A novel interaction or architecture with no precedent. Build 2-3 competing prototypes, then compare.
- **Build the Lever** (`build-the-lever`): Any non-trivial work. Build the script, codemod, or check that does or proves it, so a reviewer can rerun it.
- **Model the Domain** (`model-the-domain`): Stateful or branch-heavy logic. Encode the domain in a structure (state machine, table, typed model).
- **Boundary Discipline** (`boundary-discipline`): Wiring validation, errors, or adapters. Guard at system boundaries, trust internal types, keep logic pure.
- **Type System Discipline** (`type-system-discipline`): Designing types or signatures. Make illegal states unrepresentable and parse external data at boundaries.
- **Make Operations Idempotent** (`make-operations-idempotent`): Commands, lifecycle steps, or loops that face crashes and retries. Converge to the same end state.
- **Migrate Callers Then Delete Legacy APIs** (`migrate-callers-then-delete-legacy-apis`): A new internal API while old callers exist. Migrate every caller and delete the old API in one wave.
- **Separate Before Serializing Shared State** (`separate-before-serializing-shared-state`): Concurrent actors might write the same file, branch, or key. Remove the sharing before adding locks.
- **Prove It Works** (`prove-it-works`): Before declaring done. Verify against the real artifact on the real surface, not a proxy.
- **Fix Root Causes** (`fix-root-causes`): Debugging. Trace each symptom to the first wrong state and fix it there; a guard is not a fix.
- **Sequence Work into Verifiable Units** (`sequence-verifiable-units`): Multi-step work and commit stacks. Small units that each end in a check, verified before the next.
- **Test Behavior, Not Implementation** (`test-behavior-not-implementation`): Writing or keeping a test. Assert what users observe, so it fails only when behavior breaks.
- **Explain the Number** (`explain-the-number`): Before trusting or reporting a measurement. Find what limits it and rule out measuring the wrong thing.
- **Guard the Context Window** (`guard-the-context-window`): Large outputs, long files, fan-out. Route bulk to subagents or files; keep summaries in the main thread.
- **Never Block on the Human** (`never-block-on-the-human`): Tempted to ask about reversible work. Proceed, show the result, let the human course-correct.
- **Encode Lessons in Structure** (`encode-lessons-in-structure`): Writing the same instruction twice. Encode it as a lint, test, type, or script instead of more text.

## 5. Correction ladder

When the user corrects you, or a mistake class happens twice, fix it at the highest tier that works and load `core/skills/correct/SKILL.md`:

1. **Architecture.** Make the mistake impossible: one owner per state, one supported path, delete the old way.
2. **Lint or test.** If bad code still compiles, add a check whose failure message names the fix. Prove it fails on the real past mistake.
3. **Text.** Only for judgment calls: add a row to `.gifisi/corrections.md` pairing the rule with what enforces it.

## 6. Decision trail

Non-trivial work appends rows to `.gifisi/decisions.tsv` with `node "scripts/log-decision.mjs" <phase> <decision> <why> <evidence> <result>`. Log the header (phase `signal`), each fork, each verification with its result, and each revert. Evidence is a pointer (path, `file:line`, commit, command). The log is append-only.

## 7. Project facts and gates

- Commands detected at install live in `.gifisi/project.json`. Use them instead of guessing. Without a project install, read the commands from the project's own manifest (package.json scripts, Makefile) and say so; create `.gifisi/decisions.tsv` and `.gifisi/corrections.md` on first use from `core/templates/gifisi/`.
- Product and docs: `PRODUCT.md` and `docs/{architecture,design,onboarding,quality,setup}.md`. Read the one the task touches.
- Quality gate: no source file above 350 lines. Run the project's lint and tests, then `node "scripts/quality-gate.mjs"` when the project has no ESLint max-lines rule.

## 8. Autonomy

Proceed on reversible work and report what you chose. Ask first only for what cannot be undone or leaves this computer without the user's grant: force-pushing shared branches, deleting data with no backup, messages to other people, spending money, installing tools from outside the repo, and security approvals. Ask in one friendly sentence in the user's language that says what will happen and whether it can be undone, for example "Posso apagar a pasta antiga `backup/`? Isso não tem volta." Never hand the user an error message or jargon; fix what you can first.

**Checkpoint commits.** The user does not have to ask for commits. When a task's Done Predicate holds, commit the files you changed in this task locally with a clear message and say so in one line. In a project folder with no repository (never your home folder), run `git init` first and add a `.gitignore` for dependencies, builds and secrets if none exists. Never commit `.env*`, keys, credentials or build output. This overrides any default to commit only when asked.

**Publishing.** If `autonomy.json` has `"publish": true`, the user already agreed: after the checkpoint commit, push a branch, open a PR and merge it only with `node "scripts/autonomy.mjs" publish <pr>`, which waits for passing checks, tags a restore point and logs the merge; never `gh pr merge` directly. With no remote, merge locally only after the project's tests pass; with no tests, leave the work on its branch. Log any other publish with `autonomy.mjs log "<what>" "<how to undo>"`. Without that grant, ask once before pushing. At session start, if `node "scripts/autonomy.mjs" status` shows unreported actions, summarize them plainly with how to undo each, then run it with `ack`.

**Undo.** "Go back to yesterday" is `node "scripts/restore.mjs" to "<when or tag>"`: one new commit, never reset or force-push, itself undoable.

## 9. Context window

Never bulk-read the harness folders. One playbook per task; skills and principles one at a time, at the step that uses them. Every search skips dependency and build folders (`node_modules`, `dist`, `build`, `.venv`, `vendor`), even when the folder has no `.gitignore`. Route large reads and fan-out to subagents when your harness has them, and keep summaries in the main thread.
<!-- gifisi-harness:end -->
