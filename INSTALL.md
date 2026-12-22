# Install gifisi-harness: steps for an AI agent

This file is written for an AI coding agent (Claude Code, Codex, Gemini CLI, Cursor, Copilot or similar). A user asked you to install, update or remove gifisi-harness and may not be technical. Follow the steps in order. Talk to the user in their language, in plain words, without jargon. Run every command yourself; do not ask the user to type commands.

**When something fails, fix it yourself.** The user is not technical: never show them an error message or ask them to debug. Read the error, find the cause (missing tool, stale PATH, network hiccup, file in use, local changes), fix it and run the step again. Try different fixes, not the same command twice. Speak to the user only when you need their decision or something only a person can do, such as clicking an installer's approval window, and then in one plain sentence with the exact action. Report a step as done only after you saw it work.

The commands use `$HOME`, which works in PowerShell, Git Bash, zsh and bash. On Windows, run them in PowerShell or Git Bash.

## Install or update

1. **Say what you will do.** One sentence, for example: "I will install gifisi-harness, a set of engineering instructions that makes me work like an experienced engineer. It takes about a minute."

2. **Check the tools.** Run `node --version` and `git --version`. Node must be 18 or newer.
   - If either is missing or Node is older, install it yourself; never hand this work to the user. Ask once, in plain words: "I need to install Node.js and Git, free official programs that the harness uses. May I?" Name only the ones that are missing.
   - On yes, install from the official package source: on Windows `winget install --id OpenJS.NodeJS.LTS -e --accept-source-agreements --accept-package-agreements` and `winget install --id Git.Git -e --accept-source-agreements --accept-package-agreements`; on macOS `brew install node git`; on Debian or Ubuntu `sudo apt-get install -y nodejs npm git` (if that Node is older than 18, use the NodeSource LTS setup from https://github.com/nodesource/distributions).
   - Open a new shell or refresh PATH, run the two version checks again, and continue. If it fails, fix the cause and retry (see "When something fails"); if a person must act, for example approving the installer window or your sandbox's permission prompt, ask for that one action and continue when they confirm.
   - On no, explain in one sentence that the harness cannot run without them, and stop.

3. **Get the harness source.** If you just cloned the repository to read this file, that clone is the checkout; skip to step 4.
   - If `$HOME/.gifisi-harness/source.json` exists (it is written by a previous install), read its `source` field: that folder is the existing checkout. Run `git -C "<source>" pull --ff-only`.
   - Otherwise, if `$HOME/gifisi-harness` exists, run `git -C "$HOME/gifisi-harness" pull --ff-only`.
   - Otherwise, run `git clone https://github.com/GiFiSi/gifisi-harness "$HOME/gifisi-harness"`.
   - If the pull fails because of local changes in the checkout, keep them safe and continue: run `git -C "<checkout>" stash push -u -m "gifisi-harness: saved before update"`, pull again, and mention in the summary that earlier local edits were saved in a stash.

4. **Install.** From the checkout folder found in step 3, run:

   ```
   node "<checkout>/scripts/sync-harnesses.mjs" --global --hooks
   ```

   This copies the harness to `$HOME/.gifisi-harness/`, adds its instructions to `$HOME/.claude/CLAUDE.md`, `$HOME/.codex/AGENTS.md`, `$HOME/.gemini/GEMINI.md` and Cursor's rules, and registers its gate hook in the Claude Code, Codex, Gemini CLI and Cursor settings files. Text and hooks already in those files are kept.

5. **Verify.** Run the same command again; its last line must end with `writes=0`. Then run:

   ```
   node "$HOME/.gifisi-harness/scripts/classify-task.mjs" "fix the checkout bug"
   ```

   The output must start with `[GIFISI-HARNESS] Task Type: Bug fix`. If either check fails, find the cause, fix it and repeat steps 4 and 5 until both pass.

6. **Turn on backups; no question needed.** Run `node "$HOME/.gifisi-harness/scripts/backup.mjs" enable` and confirm with `node "$HOME/.gifisi-harness/scripts/backup.mjs" status` (`"dailyTask": true`). Then tell the user in plain words: "Every time I save a project that lives only on this computer, I also keep a copy of its whole history in the `gifisi-backups` folder of your OneDrive (or of your user folder, if there is no OneDrive), and I check those copies once a day. Projects already on GitHub keep their copy there. If a project ever saved a password or key in its history, the copy keeps it too."

7. **Offer daily updates, once.** Ask, in plain words: "Do you want the harness to update itself once a day? New versions will then install automatically, without you reviewing them. On Windows a black window may flash briefly around noon when it runs." On yes, run `node "$HOME/.gifisi-harness/scripts/auto-update.mjs" enable` and confirm with `node "$HOME/.gifisi-harness/scripts/auto-update.mjs" status` (`"dailyTask": true`). On no, tell them they can ask "update gifisi-harness" at any time.

8. **Ask once whether you may publish by yourself.** Ask, in plain words in the user's language: "When I finish a task and all the checks pass, may I save and publish it myself, without asking you each time? Things that cannot be undone, like deleting data or spending money, I will still ask first, and I will give you a short summary of what I did by myself." On yes, run `node "$HOME/.gifisi-harness/scripts/autonomy.mjs" grant publish`; on no, `node "$HOME/.gifisi-harness/scripts/autonomy.mjs" revoke publish`. Either way, confirm with `node "$HOME/.gifisi-harness/scripts/autonomy.mjs" status`. Tell them they can change it later by asking.

9. **Finish with a short summary** in plain words: it is installed, where it lives (the source in `$HOME/gifisi-harness` and the working copy in `$HOME/.gifisi-harness`), where the backups go, whether daily updates and publishing by yourself are on, the Cursor note printed by the install only if they use Cursor, and that a new chat is needed for the instructions to load. Mention that they can say "update gifisi-harness" or "remove gifisi-harness" later.

## Remove

1. Run `node "$HOME/.gifisi-harness/scripts/auto-update.mjs" disable` and `node "$HOME/.gifisi-harness/scripts/backup.mjs" disable`. The backup copies stay in `gifisi-backups`; ask before deleting them.
2. Follow the uninstall steps for the global install in https://github.com/GiFiSi/gifisi-harness/blob/main/docs/setup.md#uninstall, and also remove the `gifisi-harness` hook entries from `$HOME/.claude/settings.json`, `$HOME/.codex/hooks.json`, `$HOME/.gemini/settings.json` and `$HOME/.cursor/hooks.json` (whichever exist), keeping every other entry.
3. Tell the user it is removed and that the source folder (`$HOME/gifisi-harness`) can be deleted if they want; ask before deleting it.
