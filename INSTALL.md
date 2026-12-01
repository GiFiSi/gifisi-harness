# Install gifisi-harness: steps for an AI agent

This file is written for an AI coding agent (Claude Code, Codex, Cursor or similar). A user asked you to install, update or remove gifisi-harness and may not be technical. Follow the steps in order. Talk to the user in their language, in plain words, without jargon. Run every command yourself; do not ask the user to type commands.

The commands use `$HOME`, which works in PowerShell, Git Bash, zsh and bash. On Windows, run them in PowerShell or Git Bash.

## Install or update

1. **Say what you will do.** One sentence, for example: "I will install gifisi-harness, a set of engineering instructions that makes me work like an experienced engineer. It takes about a minute."

2. **Check the tools.** Run `node --version` and `git --version`. Node must be 18 or newer.
   - If either is missing or Node is older, stop. Tell the user what is missing and that installing it is their decision: Node.js LTS from https://nodejs.org and Git from https://git-scm.com. Offer to continue once they have installed it. Do not install them yourself without a clear yes.

3. **Get the harness source.** If you just cloned the repository to read this file, that clone is the checkout; skip to step 4.
   - If `$HOME/.gifisi-harness/source.json` exists (it is written by a previous install), read its `source` field: that folder is the existing checkout. Run `git -C "<source>" pull --ff-only`.
   - Otherwise, if `$HOME/gifisi-harness` exists, run `git -C "$HOME/gifisi-harness" pull --ff-only`.
   - Otherwise, run `git clone https://github.com/GiFiSi/gifisi-harness "$HOME/gifisi-harness"`.
   - If the pull fails because of local changes in the checkout, stop and tell the user; do not discard their changes.

4. **Install.** From the checkout folder found in step 3, run:

   ```
   node "<checkout>/scripts/sync-harnesses.mjs" --global --hooks
   ```

   This copies the harness to `$HOME/.gifisi-harness/`, adds its instructions to `$HOME/.claude/CLAUDE.md`, `$HOME/.codex/AGENTS.md` and Cursor's rules, and registers its hooks in `$HOME/.claude/settings.json` and `$HOME/.codex/hooks.json`. Text and hooks already in those files are kept.

5. **Verify.** Run the same command again; its last line must end with `writes=0`. Then run:

   ```
   node "$HOME/.gifisi-harness/scripts/classify-task.mjs" "fix the checkout bug"
   ```

   The output must start with `[GIFISI-HARNESS] Task Type: Bug fix`. If either check fails, tell the user the install did not complete and show the error.

6. **Offer daily updates, once.** Ask, in plain words: "Do you want the harness to update itself once a day? New versions will then install automatically, without you reviewing them. On Windows a black window may flash briefly around noon when it runs." On yes, run `node "$HOME/.gifisi-harness/scripts/auto-update.mjs" enable` and confirm with `node "$HOME/.gifisi-harness/scripts/auto-update.mjs" status` (`"dailyTask": true`). On no, tell them they can ask "update gifisi-harness" at any time.

7. **Codex only.** If the user uses Codex, tell them about the one manual step, and that it is optional: open Codex, type `/hooks`, and approve the two entries whose command ends in `codex-gate.mjs`. Codex asks a person to approve new hooks for safety, so you cannot do it for them. Without this step the harness still works through its instructions.

8. **Finish with a short summary** in plain words: it is installed, where it lives (the source in `$HOME/gifisi-harness` and the working copy in `$HOME/.gifisi-harness`), whether daily updates are on, the Codex step if it applies, the Cursor note printed by the install only if they use Cursor, and that a new chat is needed for the instructions to load. Mention that they can say "update gifisi-harness" or "remove gifisi-harness" later.

## Remove

1. Run `node "$HOME/.gifisi-harness/scripts/auto-update.mjs" disable`.
2. Follow the uninstall steps for the global install in https://github.com/GiFiSi/gifisi-harness/blob/main/docs/setup.md#uninstall, and also remove the `gifisi-harness` hook entries from `$HOME/.claude/settings.json` and `$HOME/.codex/hooks.json`, keeping every other entry.
3. Tell the user it is removed and that the source folder (`$HOME/gifisi-harness`) can be deleted if they want; ask before deleting it.
