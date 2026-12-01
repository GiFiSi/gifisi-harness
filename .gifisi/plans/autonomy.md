# Autonomy: the harness acts like an engineer without being asked

What changes: hooks enforce the header in Claude Code and Codex, verified work is committed locally, new projects are adopted, and installs learn about updates. Unit 1 lands as its own PR; units 2 to 4 land as one PR stacked on it, one commit per unit.

Dependency graph: U1 → U2, U1 → U3, U1 → U4 (U2, U3 and U4 all touch the gate or the installer, so they are sequenced).

### Unit 1: hooks registered by the installer, gate ignores system messages
- [ ] Depends on: none
- [ ] Files: scripts/harness-gate.mjs, scripts/codex-gate.mjs (new), scripts/lib/hook-registry.mjs (new), scripts/sync-harnesses.mjs, install.sh, core/harness/manifest.json, scripts/tests/*, docs/setup.md, README*.md
- [ ] Change: `install.sh --global --hooks` merges the Claude gate into `~/.claude/settings.json` and the Codex gate into `~/.codex/hooks.json`, keeping every other entry; the gate stays silent on `<task-notification>` and other system tags
- [ ] Result: a second `--global --hooks` run reports writes=0; existing hooks are byte-identical; a Codex turn with a real task gets one deny that carries the classified header
- [ ] Unit: hook-registry merge tests (existing entries kept, no duplicate on rerun, broken JSON skipped), codex-gate tests (deny once per turn, never without a stored header), gate test with a real notification string
- [ ] Live: one real Codex run at home with the installed hook (INCONCLUSIVE until the user reports it)

### Unit 2: local commits after verified work
- [ ] Depends on: Unit 1
- [ ] Files: core/playbooks/feature.md, core/playbooks/bug-fix.md, core/playbooks/refactoring.md, scripts/tests/playbook-cleanup.test.mjs
- [ ] Change: after the Done Predicate holds, commit the changed files locally with a clear message; `git init` only at a project root with a manifest; never `.env*` or keys; push only after asking in plain words
- [ ] Result: a non-technical user ends a task with a local commit and a one-line note, without asking for it
- [ ] Unit: playbook test asserts the commit step, the secret guard and the no-push rule

### Unit 3: adoption of projects that have no `.gifisi/`
- [ ] Depends on: Unit 1
- [ ] Files: scripts/harness-gate.mjs, scripts/codex-gate.mjs, scripts/tests/gate.test.mjs
- [ ] Change: when the cwd is a project root with a manifest and no `.gifisi/`, the gate adds one line telling the agent to run the project install once and say so to the user
- [ ] Result: the first task in a client project installs the harness there
- [ ] Unit: gate test for a project root, a home folder and a folder with no manifest

### Unit 4: update check
- [ ] Depends on: Unit 1
- [ ] Files: scripts/sync-harnesses.mjs (records the source checkout), scripts/lib/update-check.mjs (new), scripts/harness-gate.mjs, tests, docs/setup.md
- [ ] Change: once a day, with a short timeout and fail-open, compare the installed commit with the source remote; when behind, the gate asks the agent to offer the update once; on yes, `git pull --ff-only` plus `install.sh --global --hooks`
- [ ] Result: an installed machine learns about a new version without anyone remembering to update
- [ ] Unit: update-check tests with a stubbed fetch (behind, current, offline, cached)
- [ ] Bootstrap: installs older than Unit 4 need one manual `git pull` and `install.sh --global --hooks`
