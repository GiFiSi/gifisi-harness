---
name: mudanca-segura
description: Change a production service on the user's server without losing data or leaking secrets - back up first, change, check health, roll back by itself when unhealthy, log the undo. Use before any write on the server.
origin: gifisi
---

# Safe production change

## When to use

- Before any command that writes on the server: config edits, container restarts or recreation, workflow edits, package updates, file moves.
- Not for read-only checks; those still follow the secret-dump list below.

## Procedure

1. Name what the change touches (files, volumes, workflow ids, database tables) and copy each one aside with a dated suffix, for example `cp -a <file> <file>.bak-<yyyymmdd-hhmm>` or the backup command the server documentation names. Confirm the copy exists and has the same size before going on.
2. Write the health check before the change: the exact command and the output that means healthy (container `Up`, health endpoint 2xx, last workflow run succeeded). Run it once to record the before state.
3. Make the smallest change that fixes the observed problem.
4. Run the health check again. If it is not healthy within the documented start time, restore the copies from step 1, restart what was restarted, run the check again, and report the rollback.
5. Log the change with `node scripts/autonomy.mjs log "<what changed on the server>" "<restore command for the copy>"` and a decision row with phase `fix`.

## Rules that never bend

- Never delete data, volumes, databases or backups. Old copies are moved aside, not removed.
- Never print or store a secret. Commands that dump secrets are not run: `docker inspect` without a `--format` that excludes `Env`, `docker compose config`, `env`, `printenv`, `cat .env` or any `*.env`, n8n credential exports, database dumps of credential tables, and shell history. To prove a value exists or matches, use the documentation's HMAC method.
- A test copy of a workflow, job or service uses its own cursors, continuation points, queues and output targets. List every piece of state the test writes, make each one test-only, and prove it with `node scripts/check-test-state.mjs <prod.json> <test.json>` on the exported configs.

## Output

The backup paths, the before and after health output, the rollback result when one happened, and the undo command that was logged.

## Source

Written for gifisi-harness from the user's guards of 2026-12-02 (back up first, check health, roll back by itself, never delete data or backups, never print secrets) and the server documentation's secret policy (ADR-001, HMAC evidence).
