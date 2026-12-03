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

## User review, 2026-12-02 (approved with these changes; they override the sections above)

1. **Layout A is approved.** Folder packs in this repo. Separate repos are rejected.
2. **The user never names an area.** All packs are available and the agent picks one from the request. There is no "install pack X" step for the user. Each pack ships a short summary (an index entry), so the agent reads only the index and opens one pack when it needs that pack. This keeps tokens and context low with 300 or more skills.
3. **Routing is structure, not router text.** The gate (code) reads the pack index and prints the chosen pack playbook. The router gets zero lines per pack. Only agents without a gate (Codex) get one fixed generic line ("no core route fits: run classify-task, which also searches the pack index"). Step U6a, the router cut, is needed only if that one line does not fit.
   - The user asked for proof that this is the best option. Before building, prototype at least two routing designs and measure them on a golden prompt set of 30 or more real prompts from this machine's transcripts. Compare gate index lookup against keyword signals and against index plus summary match. Measure accuracy, extra tokens per turn and false routes. Record the numbers in decisions.tsv, then pick.
4. **Generic words may route to a pack.** Revise risk 1: a word like "erro" may lead to a pack, such as an investigation pack, when that pack fits best. The rule is "the best fit wins, measured by golden prompts", not a list of banned words. Real failure to include as a golden prompt: on 2026-12-02 the gate sent a design-feedback message to Bug fix only because it contained "erro" (the score was 1 and there was no runner-up). A single weak keyword with no runner-up must not force a route; it must fall to UNMATCHED or to an index lookup.
5. **Namespacing (`<pack>/<name>`) is approved.**
6. **Stale versions and leftovers must be impossible, not only detected.**
   - Install records a content hash per pack.
   - `check-install` and the daily auto-update compare the hashes and repair by themselves: re-copy and re-render.
   - Uninstall is list-first and then files, and it is idempotent.
   - A test proves that a half-removed pack and a stale pack are both repaired automatically.
7. **Every interrogate risk is reproduced as a failing test before its fix.** Reasoned claims alone are not accepted.
8. **Test state never shares production state (new core rule).** A test copy of a workflow, job or service must use its own cursors, continuation points, queues and output targets. Origin: on 2026-12-02 an n8n test copy shared the production continuation point, and the agent had to ask before testing. Encode this structurally: a step in the bug-fix and feature playbooks with a checklist item ("list every piece of state the test writes; each one must be test-only"). Also add a lint-like check where possible. Check first whether pstack already has this and cite it if it does.

## U7: first pack is `servidor` (server review), decided 2026-12-02

- **Target:** the host behind an SSH alias in `~/.ssh/config`. Documentation master: the documentation folder recorded in the local profile `servidor.json`.
  - Entry points: `README.md`, `document/READING_GUIDE.md`, `document/README.md` (index by domain), `19-disaster-recovery`, `21-troubleshooting`, `22-restore-tests` and the ADRs.
  - The documentation has its own source-of-truth tags (OBSERVED, VALIDATED, HISTORICAL, INFERRED, UNKNOWN) and a no-secrets rule (secrets appear as HMAC only, see ADR-001). The pack must follow both.
- **Job:** review the projects on the server (n8n, Evolution, ERP, backups and others) and keep the documentation current, so the next agent starts from correct docs. Reuse the tests and data that already exist in the docs, and do not collect them again.
- **The user granted fixes too.** The pack may fix production services, not only document them. Guards, required by the pack playbook and tested:
  - Before any change, back up or snapshot what is touched. Afterwards, check that the service is healthy, and if it is not, roll back by itself.
  - Never delete data or backups. Never print or store secrets.
  - Log each fix with `autonomy.mjs log "<what>" "<how to undo>"` so the next summary reports it.
  - Test copies follow rule 8.
- **The user approved git in the docs folder.** Run `git init` inside the documentation folder recorded in the local profile `servidor.json` on the server: local only, no remote, nothing leaves the server. Each documentation update is a commit there, so it can be undone.
- **Proof for U7:**
  - The validator passes.
  - A real request about the server (one that does not name the pack) is routed to it.
  - One real review session runs on the server and leaves a doc commit there.
  - The run is recorded in decisions.tsv.
