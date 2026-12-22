---
name: docs-do-servidor
description: Read and update the server's own documentation - find the right chapter from its reading guide, reuse the tests and data it already holds, tag every statement with its evidence level, and commit each update in the documentation folder on the server.
origin: gifisi
---

# Server documentation

## When to use

- At the start of any server task, to learn the current state before touching anything.
- At the end, to record what was observed or changed so the next agent starts from correct docs.

## Procedure

1. Open the documentation folder named in the local profile. Read its top `README.md`, then the reading guide and the domain index it links to. Pick the chapter of the component, plus troubleshooting, disaster recovery and restore tests when the task is an incident, and the ADRs the chapter cites.
2. Reuse what the chapter already holds: its validation commands, inventories and last results. Run a documented check again rather than inventing a new one, and only collect new data the chapter lacks.
3. When writing, follow the documentation's own anatomy and tags: OBSERVED for what you saw now, VALIDATED for what a test proved, HISTORICAL for past states, INFERRED for reasoning, UNKNOWN for what you could not confirm. Never fill UNKNOWN by convenience. Date each update.
4. Secrets never enter the text. Point to the vault entry or the HMAC the policy names.
5. Commit in the documentation folder: `git -C <docs> add -A && git -C <docs> commit -m "<chapters>: <what changed>"`. The repository is local to the server and has no remote; never add one.

## Output

The chapters read, the checks reused, the chapters updated with their tags, and the commit hash on the server.

## Source

Written for gifisi-harness from the server documentation's reading guide, documentation policy and ADR-001, read on 2026-12-02.
