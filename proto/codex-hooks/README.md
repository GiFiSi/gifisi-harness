# Prototype: Codex hooks (throwaway)

Question: can a Codex hook (1) inject a marker into the model's context on every prompt and (2) deny the first tool call of each turn? This code answers it and is deleted afterwards.

Run in the machine that has the paid Codex, in a normal PowerShell or Git Bash window (not from inside a Codex chat, whose sandbox breaks a nested `codex exec`):

```bash
git fetch origin proto/codex-hooks
git switch proto/codex-hooks
node proto/codex-hooks/run-test.mjs
```

It runs two short `codex exec` turns in a temp folder, with the hooks defined in that folder only. It does not edit `~/.codex`. Paste the printed block (between the `===` lines) back into the conversation.
