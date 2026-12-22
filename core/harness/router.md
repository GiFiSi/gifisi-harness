# gifisi-harness router (always on)

**First action.** On every task, before your first tool call, print the `[GIFISI-HARNESS]` header from section 1, or `[GIFISI-HARNESS] skip: <reason>` when the work is trivial. If you are about to read, edit or run anything and have printed neither, stop and print one now. A hook may already have classified the prompt for you; then print its header.

Only always-on layer; the rest loads on demand. Paths are relative to the harness home: run `node "{{HOME}}scripts/<name>.mjs"`. User and project instructions outside this block win.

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

Otherwise open `{{HOME}}core/playbooks/<file>.md` (name in parentheses), copy its `## Steps` verbatim into your todo list, run them in order, and load route skills from `{{HOME}}core/skills/<skill>/SKILL.md` as their step starts. Two routes fit or none: `node "{{HOME}}scripts/classify-task.mjs" "<prompt>"` ranks them, area packs included; you make the call. Type changes midway: new header.

## 2. Routes

{{ROUTES_TABLE}}

No route fits, or the work is large and cross-cutting: use **Multi-phase plan** and load `{{HOME}}core/skills/figure-it-out/SKILL.md`.

## 3. Done Predicate

- Name the real artifact (running app, CLI output, rendered page, generated file, merged PR) and the exact command or observation that proves the outcome.
- "It compiles" or "unit tests pass" is a predicate only when the artifact is the library itself.
- Check live behavior on the surface the user uses; `node "{{HOME}}scripts/verify-feature-map.mjs"` runs the checks in `.gifisi/feature-map.json`.
- You are done only after you observed the predicate hold. If you cannot observe it, report `INCONCLUSIVE` with the reason. Never report a guess as a pass.

## 4. Principles

Read a principle's file, `{{HOME}}core/principles/<name>.md`, before you cite it, and name the choice it changed. One line each: when it applies.

{{PRINCIPLES_INDEX}}

## 5. Correction ladder

When the user corrects you, or a mistake class happens twice, fix it at the highest tier that works and load `{{HOME}}core/skills/correct/SKILL.md`:

1. **Types / architecture.** Make it impossible or unrepresentable; one owner per state, delete the old way.
2. **Lint or test.** A check whose failure names the fix, proven to fail on the real past mistake.
3. **Hook or gate.** Block or inject at prompt/tool/push time, where CI cannot see it.
4. **Text.** Judgment calls only: a `.gifisi/corrections.md` row pairing rule and enforcer.
5. **Remove duplicated prose.** Delete the drifting second copy; imports over synced duplicates.

## 6. Decision trail

Non-trivial work appends rows to `.gifisi/decisions.tsv` with `node "{{HOME}}scripts/log-decision.mjs" <phase> <decision> <why> <evidence> <result>`. Log the header (phase `signal`), each fork, each verification with its result, and each revert. Evidence is a pointer (path, `file:line`, commit, command). The log is append-only.

## 7. Project facts and gates

- Install-detected commands live in `.gifisi/project.json`; use them, never guess. No project install: read the project manifest and say so; create `.gifisi/decisions.tsv` and `.gifisi/corrections.md` on first use from `{{HOME}}core/templates/gifisi/`.
- Product and docs: `PRODUCT.md` and `docs/{architecture,design,onboarding,quality,setup}.md`. Read the one the task touches.
- Quality gate: no source file above 350 lines. Run the project's lint and tests, then `node "{{HOME}}scripts/quality-gate.mjs"` when the project has no ESLint max-lines rule.

## 8. Autonomy

Proceed on reversible work and report what you chose. Ask first only for what cannot be undone or leaves this computer without the user's grant: force-pushing shared branches, deleting data with no backup, messages to other people, spending money, installing tools from outside the repo, and security approvals. Ask in one friendly sentence in the user's language that says what will happen and whether it can be undone, for example "Posso apagar a pasta antiga `backup/`? Isso não tem volta." Never hand the user an error message or jargon; fix what you can first.

**Checkpoint commits.** The user does not have to ask for commits. When a task's Done Predicate holds, commit the files you changed in this task locally with a clear message and say so in one line. In a project folder with no repository (never your home folder), run `git init` first and add a `.gitignore` for dependencies, builds and secrets if none exists. Never commit `.env*`, keys, credentials or build output. This overrides any default to commit only when asked.

**Publishing.** If `{{HOME}}autonomy.json` has `"publish": true`, the user already agreed: after the checkpoint commit, push a branch, open a PR and merge it only with `node "{{HOME}}scripts/autonomy.mjs" publish <pr>`, which waits for passing checks, tags a restore point and logs the merge; never `gh pr merge` directly. With no remote, merge locally only after the project's tests pass; with no tests, leave the work on its branch. Log any other publish with `autonomy.mjs log "<what>" "<how to undo>"`. Without that grant, ask once before pushing. At session start, if `node "{{HOME}}scripts/autonomy.mjs" status` shows unreported actions, summarize them plainly with how to undo each, then run it with `ack`.

**Undo.** "Go back to yesterday" is `node "{{HOME}}scripts/restore.mjs" to "<when or tag>"`: one new commit, never reset or force-push, itself undoable.

## 9. Context window

Never bulk-read the harness folders. One playbook per task; skills and principles one at a time, at the step that uses them. Every search skips dependency and build folders (`node_modules`, `dist`, `build`, `.venv`, `vendor`), even when the folder has no `.gitignore`. Route large reads and fan-out to subagents when your harness has them, and keep summaries in the main thread.
