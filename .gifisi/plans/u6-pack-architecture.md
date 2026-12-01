# U6 design: pack architecture for other areas

Status: design only, waiting for the user's approval. Nothing here is built. Build is U6 (core refactor) and then U7 (first non-code pack).

Goal (from `.gifisi/plans/structure-and-scale.md`): core keeps the router, principles and generic playbooks. Each area is a pack with its own manifest, checked by the same contract. Adding an area means adding a pack the validator accepts or rejects. It never means editing core.

## Facts read from the current tree

- The router is full: `routerMaxChars` is 15700 in `core/harness/manifest.json` and the project router renders at 15672 characters (`node scripts/sync-harnesses.mjs --print-router project | wc -c`). Room left: 28 characters.
- The router is baked into `AGENTS.md` at install time (`installProject`, `scripts/sync-harnesses.mjs:121`), and a project install copies the whole harness tree into `<project>/.gifisi`. So "render only installed packs" is natural: the install decides what goes in.
- Routes are read from `core/harness/routes.json` in two runtime places (`scripts/classify-task.mjs:143`, `scripts/harness-gate.mjs:69`) plus the validator (`scripts/validate-harness.mjs:25`) and the router table renderer.
- The validator requires every directory to equal the core manifest exactly (`exactSet`, `validate-harness.mjs:32`), so a pack needs its own manifest or it would fail core.

## Layouts compared

- **A. Folder packs.** Each area is `core/packs/<name>/` in this repo with a `pack.json`, its own playbooks folder and its own skills folder. One loader merges core plus the packs chosen at install.
- **B. Separate repos.** Each area is its own repo or folder, listed in a registry file, fetched at install.
- **C. Baseline, no packs.** Areas stay in core with an `area` tag on routes.

Rubric, 0 to 2 per line:

| Criterion | A folders | B separate repos | C baseline |
|---|---|---|---|
| Router size cap holds as areas are added | 1: needs one one-time cut to make room, then constant cost | 1: same, plus registry text | 0: every route is a table row; 28 characters left |
| Reuses the validator | 2: same checks run on each pack folder in CI | 1: must fetch and pin before validating | 2 |
| Install and uninstall safety | 2: files come from this reviewed repo; remove is list edit plus re-render | 0: fetches third-party instructions into every session; each pack needs a skillspector scan and confirmation | 2 |
| Effort for a non-technical user | 2: "install pack X" is one sentence | 1: URLs, registry, versions | 2 |
| No workaround | 2: the cap is kept, core is not edited | 1: adds a second distribution system before one pack exists | 0: adding an area edits core, which is the thing to avoid |
| Total | **9** | 4 | 6 |

Pick: **A**. B's one real advantage, areas owned by other people, can be added later without changing the contract: a fetched pack would be scanned and then dropped into `core/packs/<name>/`, then validated as any pack. Building B now is a second system for a need nobody has.

## Pack shape

```
core/packs/<name>/
  pack.json
  playbooks/<playbook>.md
  skills/<skill>/SKILL.md
```

`pack.json`:

```json
{
  "name": "obras",
  "contract": 1,
  "title": "Obras",
  "summary": "one sentence: what area this covers",
  "routes": [{ "id": "medicao", "taskType": "...", "playbook": "medicao", "skills": ["..."], "signals": ["..."] }],
  "playbooks": [{ "name": "medicao", "title": "..." }],
  "skills": [{ "name": "...", "title": "..." }],
  "goldenPrompts": [{ "prompt": "...", "route": "obras.medicao" }]
}
```

Rules:

- **Data only.** Markdown and JSON. No scripts, no hooks, no Feature Map entries in contract 1. A pack cannot run code on the user's machine, so installing one is safe by construction.
- **Namespaced.** Outside the pack, names are `<pack>/<playbook>`, `<pack>/<skill>` and route id `<pack>.<id>`. A pack cannot shadow a core name.
- **Dependencies point one way.** A pack may use core skills and principles by bare name. Core never mentions a pack, and packs do not depend on each other.
- **"Checks" are checked data.** `goldenPrompts` are asserted by the validator against the classifier. Each pack playbook still needs the Done Predicate and Steps sections that core playbooks need.
- Core `manifest.json` does not list packs. Packs are discovered under `core/packs/`, so adding one edits no core file.

## What changes

**Loader.** One function, `loadRoutes(root, installedPacks)`, returns core routes plus pack routes. `classify-task.mjs`, `harness-gate.mjs`, the router renderer and the validator all call it. This replaces four separate reads of `routes.json`, so they cannot drift apart.

**Validator.** Extract the playbook, skill and route checks into `validateTree(root, manifest, prefix)`. Core runs it with no prefix. Every folder in `core/packs/` runs it with its own `pack.json`. New pack-only rules: file types limited to `.md` and `.json`; no bare-name collision with core; a pack signal identical to a core signal is rejected; golden prompts route as declared; core files contain no reference to `packs/`. A broken pack fails CI on its own PR, so core is never touched to reject it.

**Router and size.** Pack routes are not table rows. The router gets one generated sentence: "Areas installed: obras, ... Run `classify-task.mjs` first for these." The gate already prints the classified header for pack routes, so the table stays core-only.

- Per-pack cost is the pack name plus 2 characters. Names are at most 16 characters and at most 8 packs render, so the reserved budget is 160 characters plus the fixed sentence (about 150).
- Build step 1 of U6 frees about 400 characters (shorten principle one-liners or merge the three table rows that point to the same playbook), proven by the measure command above. The cap is not raised.
- The validator renders a fixture with 8 maximum-length pack names and fails if it passes the cap. The installer also fails closed if the real render passes the cap, and says so in plain words.

**Install and uninstall.** Selected packs are listed in `.gifisi/project.json` (`"packs"`) and, for global, in `~/.gifisi-harness/packs.json`. Install copies the pack folder, records its version, renders the router. Uninstall removes the name from the list and the folder, then re-renders. Decisions and corrections are never touched. Both are idempotent and `check-install.mjs` proves them.

**Auto-update.** The daily update replaces `core/packs/`. Installed copies keep the recorded version. `check-install` reports a mismatch and sync re-renders, so a project is never left with a router that names a pack whose files changed.

## What U7 needs

- The user names the area and 3 to 5 tasks they repeat in it. Do not guess the area.
- For each task: the real artifact it produces (a spreadsheet, a document, a message) and the observation that proves it is right. That becomes the Done Predicate.
- Built only through the contract: `pack.json`, playbooks, skills, golden prompts. If the contract cannot express it, the contract changes in U6 follow-up, not a one-off in the pack.
- Proof: the validator passes; golden prompts route to the pack; one real agent session uses the pack and the run is recorded, the same rule hooks already follow.

## Risks found by interrogate

Run mode: sequential lenses over the real files above. This scheduled run had no shell approval, so no repro was executed. Each finding is a reasoned claim tied to a file read, and the build must turn it into a failing test first.

1. **Signal hijack (input lens).** A pack with a generic signal ("erro", "fix the") outranks or ties core routes and takes over ordinary work. Mitigation: exact duplicate signals rejected by the validator, tie goes to core, golden prompts for core must still pass with every pack installed.
2. **Instructions from outside (trust lens).** A pack is text the agent obeys, so a bad pack is a prompt injection in every session. Mitigation: data-only files, validator rejects anything else, packs come from this reviewed repo, and a pack from elsewhere goes through skillspector and user confirmation (CLAUDE.md rule) before it enters `core/packs/`.
3. **Router cap (size lens).** With 28 characters free, the first pack installed would break the cap. Mitigation: the one-time cut, the 8-pack fixture, and the fail-closed install.
4. **Drift (state lens).** The router is baked into `AGENTS.md`; an update to a pack leaves a stale baked line. Mitigation: recorded version, mismatch reported by `check-install`, re-render on sync.
5. **Read-site drift (caller lens).** Four places read `routes.json`; if one is missed, the gate or the classifier cannot see packs, or sees them twice. Mitigation: single `loadRoutes`, test that gate and classifier agree on a pack prompt.
6. **Shadowing (boundary lens).** A pack playbook named `feature` could replace a core one. Mitigation: namespacing and the collision rule.
7. **Uninstall leftovers (failure lens).** A half-removed pack leaves routes pointing to deleted playbooks. Mitigation: uninstall edits the list first, then files, and `check-install` fails on a listed pack with missing files.

Dropped: a version-range `requires` field (one contract number is enough until a second contract exists); pack-to-pack dependencies (no use case).

## Build plan after approval

1. U6a: free router room, measure. 2. U6b: `loadRoutes` and `validateTree` refactor with all current tests green and no behavior change. 3. U6c: pack folder support, install and uninstall, fixture packs (one valid, one broken per rule). 4. U7: the user's first pack.

Undo: each step is a PR; the restore point tagged at merge returns the tree.
