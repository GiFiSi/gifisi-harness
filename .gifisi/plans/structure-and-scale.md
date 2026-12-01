# Structure and scale: guards that make mistakes impossible, a safety net, and room to grow

Goal: a harness that non-technical people can trust while it acts alone, built from pstack and the Vibe Coding Toolkit, and able to grow into other areas through new packs of playbooks and skills without losing its shape.

Landing order and dependencies:

- Phase A, the guards (U1, U2, U3). They are independent of each other, each touches different files, and they land in one PR.
- Phase B, the safety net (U4, then U5). U5 depends on U4.
- Phase C, packs for other areas (U6, then U7). U6 is review-gated and goes through `interrogate` and `arena` before any build; U7 depends on U6.

### U1: nothing registered by the installer ships without a live check
- [ ] Depends on: none
- [ ] Files: `scripts/validate-harness.mjs`, `.gifisi/feature-map.json` (new), `scripts/tests/`
- [ ] Change: every hook and script the installer registers in an agent's settings has a Feature Map entry that runs it the way the agent does; `validate-harness` fails otherwise
- [ ] Result: a hook like the deleted Codex gate cannot be added again without a check that runs it for real
- [ ] Unit: the validator fails on a registered hook with no entry, which re-creates the Codex gate case

### U2: nothing is published without recorded proof
- [ ] Depends on: none
- [ ] Files: `scripts/log-decision.mjs`, `scripts/autonomy.mjs`, `scripts/tests/`
- [ ] Change: `log-decision --check` fails when a `ship` row has no earlier `verify` row with result `pass` in the same work; `autonomy.mjs publish` refuses without such a row
- [ ] Result: "verified" always points at a command that was run
- [ ] Unit: the check fails on a trail with ship and no verify, the case of PR #13

### U3: designs that touch permissions, security or data go through interrogate
- [ ] Depends on: none
- [ ] Files: `core/playbooks/feature.md`, `.gifisi/corrections.md`, `scripts/tests/`
- [ ] Change: a required feature step: a design of permissions, security, data or user money runs `core/skills/interrogate/SKILL.md` and logs phase `interrogate` before the PR; the correction row records why
- [ ] Result: the autonomy grant, the backup design and the pack design get stress-tested before they land
- [ ] Unit: playbook test asserts the step; text is the rung here, because it is a judgment call

### U4: restore points and safe undo
- [ ] Depends on: U2
- [ ] Files: a new restore script in scripts/, router Publishing rule, `scripts/tests/`
- [ ] Change: every autonomous publish tags a restore point; "go back to how it was yesterday" finds the commit at that time and reverts everything after it with new commits, never reset or force-push
- [ ] Result: undo is a sentence for the user and a command for the agent, and undo itself can be undone
- [ ] Unit: a test repo with three commits, restored to a time, keeps history and matches the old tree
- [ ] Live: run against a real local project and confirm the tree matches

### U5: off-machine copy, on every change and daily
- [ ] Depends on: U4
- [ ] Files: a new backup script in scripts/, `scripts/checkpoint-hook.mjs`, `scripts/auto-update.mjs`, `INSTALL.md`, `scripts/tests/`
- [ ] Change: after each checkpoint commit, push to a backup remote (a bare repository in OneDrive when present, else in `~/gifisi-backups`); the daily task catches up and tags a daily restore point; GitHub projects use their remote
- [ ] Result: 3-2-1 for local-only projects without any setup by the user
- [ ] Unit: commit, backup, delete the project folder, restore from the backup

### U6: pack architecture for other areas (review-gated)
- [ ] Depends on: Phase A
- [ ] Files: design note first; then `core/` layout, manifest, validator
- [ ] Change: core keeps the router, principles and generic playbooks; each area is a pack with its own manifest (routes, playbooks, skills, checks), validated by the same contract; the router renders only installed packs and stays under its size cap
- [ ] Result: adding an area is adding a pack that the validator accepts or rejects, never editing core
- [ ] Review: `interrogate` plus `arena` with at least two competing layouts; the user approves before the build

### U7: the first non-code pack, as proof
- [ ] Depends on: U6
- [ ] Change: one pack for an area the user works in, built only through the pack contract
- [ ] Result: the contract holds for a real second area
