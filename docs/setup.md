# Setup

## Requirements

- Node 18 or newer. Check with `node --version`. `install.sh` stops with a clear error on older versions.
- bash. On Windows, use Git Bash. If bash is missing, run the installer script directly: `node scripts/sync-harnesses.mjs --project <path>`.
- git is optional for the harness itself. Some playbooks (opening a PR, shipping, worktree cleanup) need it in the target project.
- No npm install. The repository has no dependencies.
- `npm test` runs `node scripts/run-tests.mjs`, which passes the test files to `node --test` by name. It works on Node 18 and newer in Git Bash, `cmd.exe` and PowerShell, which do not all expand a `*.test.mjs` glob.

## Install into a project

```bash
./install.sh --project /path/to/project            # install or update
./install.sh --project /path/to/project --dry-run  # print actions only
```

The target directory is created if it does not exist. The installer copies the harness to `.gifisi/`, detects the stack into `.gifisi/project.json`, creates `.gifisi/decisions.tsv` and `.gifisi/corrections.md`, splices the router into `AGENTS.md`, makes sure `CLAUDE.md` imports `@AGENTS.md`, writes `.cursor/rules/gifisi-harness.mdc`, registers the Copilot gate in `.github/hooks/gifisi-harness.json`, and creates `PRODUCT.md` and the five `docs/` files only when they are missing. It never edits `package.json`, lockfiles, tests, lint configs, source files or `.gitignore`.

To update, pull this repository and run the same command again. Only files whose bytes changed are rewritten.

Commit `.gifisi/` with the project if you want teammates and CI to share the decision trail and the Feature Map. Nothing in the harness requires it.

## Install globally

```bash
./install.sh --global                       # under your home directory
./install.sh --global --home /some/dir      # under another directory
./install.sh --global --dry-run
```

This copies the run-time part of the harness to `<home>/.gifisi-harness/`: `core/` (playbooks, principles, skills, prompts, templates, harness data), the runtime scripts with all of `scripts/lib/`, LICENSE and `docs/THIRD_PARTY_NOTICES.md`. It leaves out `README.md`, the rest of `docs/`, `install.sh`, `package.json`, `scripts/tests/`, `scripts/smoke/` and the repository-only scripts (`validate-harness.mjs`, `check-install.mjs`, `run-autonomous-smoke-test.mjs`, `run-tests.mjs`), so run those proof commands from a checkout of this repository. It then splices the router into `<home>/.claude/CLAUDE.md` (an import bridge), `<home>/.codex/AGENTS.md` and `<home>/.gemini/GEMINI.md`, and writes `<home>/.cursor/rules/gifisi-harness.mdc`. Your own text in those files is kept. Cursor may only load user-level rules that you add in its Settings; the file is written, but loading it is not verified.

With the gate hooks registered, the first real task in a project folder that has a `.git` or a manifest (`package.json`, `pyproject.toml`, `go.mod` and similar) but no `.gifisi/` tells the agent to run the project install there once and say so; the home folder and folders with no project marker are left alone. With only a global install, a project has no `.gifisi/project.json`. The router then tells the agent to read the project's commands from its own manifest (`package.json` scripts, Makefile) and to create `.gifisi/decisions.tsv` and `.gifisi/corrections.md` from `<home>/.gifisi-harness/core/templates/gifisi/` the first time it needs them.

A project install and a global install can coexist. Instructions in the project's own files outside the managed block take precedence over the router.

## Make the router fire on every task (gate hooks)

The router is text, and an agent can ignore text. The gate hook removes that choice: on every real prompt the client runs `scripts/harness-gate.mjs`, which classifies the prompt with the same classifier and puts the `[GIFISI-HARNESS]` header and the playbook path in the agent's context. It costs no model tokens to decide, adds about five lines per task, and stays silent for slash commands and replies like "ok" or "sim". A prompt that is only conversation gets a visible `[GIFISI-HARNESS] skip: <reason>` line instead of a silent skip.

It is off until you register it, because it edits agent settings. For every project, run `./install.sh --global --hooks`: it registers the same gate in `~/.claude/settings.json`, `~/.codex/hooks.json`, `~/.gemini/settings.json` (BeforeAgent) and `~/.cursor/hooks.json`, each in the format that client reads, keeps every other hook in those files, and a second run writes nothing. Running `--global` without `--hooks` removes our entries from all four files and keeps everyone else's. A project install registers the gate for Copilot in `.github/hooks/gifisi-harness.json`; Copilot drops `userPromptSubmitted` output today, so that is a registration, not a proven injection. In a project install, merge the `UserPromptSubmit` entry from `core/templates/hooks/claude-settings.json` into `.claude/settings.json`; the command is `node "$CLAUDE_PROJECT_DIR/.gifisi/scripts/harness-gate.mjs"`. `--hooks` also registers `scripts/checkpoint-hook.mjs` as a Claude Code Stop hook. When a turn ends in a project folder with uncommitted changes, or with files and no repository, it hands the turn back once with the checkpoint rule, so the agent commits verified work or says in one line why it is not verified; it never commits by itself and never pushes. Set `GIFISI_CHECKPOINT=0` to turn it off. Set `GIFISI_GATE=0` to turn both gates off without editing settings. The gate stays silent on turns the client starts by itself, such as task notifications and session or CI events.

Known limit, Codex on Windows: Codex 0.169 starts every command hook through PowerShell, and on a tested machine the gate never reached Node within its 10-second timeout, so it can fail silently there even after approval; the router text in `~/.codex/AGENTS.md` is the fallback. A longer timeout changes the hook's hash and needs a new approval in Codex's `/hooks` screen.

## Updates

The global install records its source checkout, the installed commit and whether `--hooks` was used in `<home>/.gifisi-harness/source.json`. With the gate hooks registered, the first real prompt of each day asks GitHub, with a 2.5 second timeout, whether the source repository's `main` is ahead of the installed commit. When it is, the gate asks the agent to offer the update in plain words once that day; on yes the agent runs `git -C <source> pull --ff-only` and the same `install.sh --global` command again. Nothing is downloaded or changed without that yes. Offline, a checkout with commits of its own, or a source that is not on GitHub stays silent. In Codex the offer reaches the model only through the first tool-call deny, so a day whose first real prompt uses no tool loses that day's offer. Set `GIFISI_UPDATE_CHECK=0` to turn the check off. To update without asking at all, `node <home>/.gifisi-harness/scripts/auto-update.mjs enable` adds a daily task (Windows Task Scheduler at 12:00, started through `conhost.exe --headless` so no console window opens, or cron elsewhere) that installs the remote `main` of the source checkout's `origin` (fetched into a temporary copy, so uncommitted files and unmerged branches in the checkout are never installed; if the remote cannot be fetched nothing is installed and the reason is logged) and reinstalls with the same flags; `disable` removes it, `status` shows it, and each run is logged in `<home>/.gifisi-harness/.state/auto-update.log`. A day the computer is off at that time is skipped. Installs made before this check existed need one manual `git pull` and `./install.sh --global --hooks`.

## Publishing without asking

The user decides once, at install time, whether the agent may publish finished work by itself. `node <home>/.gifisi-harness/scripts/autonomy.mjs grant publish` (or `revoke publish`) records the answer in `<home>/.gifisi-harness/autonomy.json`, and `status` shows it. With the grant, after the checkpoint commit the agent pushes a branch, opens a PR and lets it merge only through a check: GitHub auto-merge when the repository has CI, a merge after the project's tests pass when it has none, and an open PR when there are no tests. Force-pushing, deleting data without a backup, messages to other people, spending money and security approvals still need a question, asked in one friendly sentence. The agent records each publish with `autonomy.mjs log "<what>" "<how to undo>"`; on the next real prompt the gate asks it to open with a short summary of those actions and how to undo each, then `autonomy.mjs ack` clears them.

## Measure whether the harness fires

`node scripts/harness-usage.mjs` reads your Claude Code transcripts (`~/.claude/projects`) and counts the real, non-trivial prompts that got a `[GIFISI-HARNESS]` header, a visible `skip:` line, or neither. It prints counts only, never prompt text. `rate` is (header + skip) / eligible. Use `--since 2026-11-27T19:43:39Z` to measure from the moment you registered the gate hook, and `--json` for a machine-readable report. From the global install, run `node ~/.gifisi-harness/scripts/harness-usage.mjs`. It covers Claude Code only; Codex, Gemini CLI, Cursor and Copilot sessions are not read.

## Windows and Git Bash notes

- Git Bash maps `/tmp` to your user temp directory (`%TEMP%`). Node on Windows resolves a bare `/tmp/x` to `C:\tmp\x`, a different place. `install.sh` converts path arguments with `cygpath -m` before passing them to Node, so `./install.sh --project /tmp/test-harness-target` writes to the same directory bash sees.
- The repository scripts compute their temp directory from the operating system (the `tmpRoot()` helper in `scripts/lib/paths.mjs`), so `check-install.mjs` and the smoke test use the same `/tmp` as Git Bash.
- `.gitattributes` forces LF for `*.sh`, `*.mjs`, `*.md`, `*.json` and `*.tsv`. If `install.sh` fails with `$'\r': command not found`, the checkout converted it to CRLF; run `git add --renormalize .` or check out again.
- Existing CRLF files in your project stay CRLF. The installer writes the managed block with the file's own line endings.
- Run `install.sh` from Git Bash, not from `cmd.exe` or PowerShell. From PowerShell you can call `bash ./install.sh --project C:/path/to/project`.

## Verify an install

```bash
node <project>/.gifisi/scripts/validate-project.mjs --root <project>
```

It checks the managed blocks, the Cursor rule, the copied playbooks, principles and skills, `.gifisi/project.json`, `.gifisi/decisions.tsv`, `.gifisi/corrections.md`, `PRODUCT.md`, the five docs and the router size, and exits 1 on any failure.

## Uninstall

The harness writes only inside managed markers, its own directories and files it created. Remove them in this order.

Project install:

1. In `AGENTS.md`, delete everything from the line that starts with `<!-- gifisi-harness:begin` through the line `<!-- gifisi-harness:end -->`, inclusive. If the installer created `AGENTS.md` from the template and you never edited it, delete the file instead.
2. In `CLAUDE.md`, delete the managed block the same way. If the installer created the file (a source comment plus `@AGENTS.md`), delete the file.
3. Delete `.cursor/rules/gifisi-harness.mdc`.
4. Delete `.gifisi/`. It contains project data: `.gifisi/decisions.tsv`, `.gifisi/corrections.md` and `.gifisi/feature-map.json`. Copy them elsewhere first if you want to keep the decision trail or the Feature Map.
5. Keep `PRODUCT.md` and `docs/`. They were created from templates, but they are your documents now.

Global install:

1. Delete the managed block from `<home>/.claude/CLAUDE.md`, `<home>/.codex/AGENTS.md` and `<home>/.gemini/GEMINI.md`. Delete any of those files if it held nothing else.
2. Delete `<home>/.cursor/rules/gifisi-harness.mdc`, and remove the rule from Cursor Settings if you added it there.
3. Remove the gifisi-harness hook entries from `<home>/.claude/settings.json`, `<home>/.codex/hooks.json`, `<home>/.gemini/settings.json` and `<home>/.cursor/hooks.json`, keeping every other entry (running `--global` without `--hooks` before deleting does this for you).
4. Delete `<home>/.gifisi-harness/`.

Running the installer again after an uninstall recreates everything from scratch.

## Source

- `docs/01-installation.md`, `docs/03-environment-setup.md` and `templates/project-docs/setup.md.template`, Vibe Coding Toolkit by Matheus Gomes (MIT): setup document layout and installation steps.
- `pstack/docs/guide/01-setup.md`, pstack by Lauren Tan (MIT): installing the harness and choosing where it loads.
