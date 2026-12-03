---
name: revisao
title: Server review
summary: Review a self-hosted server and its services from its own documentation, fix what is broken behind a backup and an automatic rollback, and leave the documentation current as a commit on the server.
skills: [servidor/docs-do-servidor, servidor/mudanca-segura, how, why]
principles: [prove-it-works, fix-root-causes, separate-before-serializing-shared-state, make-operations-idempotent]
---

# Server review

You own the server task: read the server's own documentation first, check the live state, fix only behind a backup, and leave the documentation better than you found it. The next agent starts from that documentation, so a fix that is not written down is half done.

## When to use

- A request about the user's own server or a service on it: automations, scheduled reports, WhatsApp gateway, ERP, databases, backups, containers, the server documentation.
- A scheduled review of the server, or after an incident, to bring the documentation back in line with reality.
- Not for code in a project repository (use the core playbooks), and not for a cloud provider's console the user does not own.

## Done Predicate

The live check that motivated the work (service health, a workflow run, a report delivery, a backup listing) shows the expected state on the server, and the documentation folder on the server has a new commit that records what was observed or changed, with its evidence tag.

```
Done Predicate: <live check command> on <host alias> shows <expected>; `git -C <docs folder> log -1` on the server shows the documentation commit for it.
```

A check you could not run on the server is `INCONCLUSIVE`, never a pass.

## Steps

1. Read the local profile `servidor.json` in the harness home for the SSH alias and the documentation folder; if it is missing, ask the user once for both and write it. Never put host names or paths in the pack.
2. Read the documentation with `servidor/docs-do-servidor`: the reading guide, the chapter of the component, troubleshooting, disaster recovery and the related ADRs. Reuse its tests and data; do not collect them again.
3. Check the live state read-only and tag each finding OBSERVED, VALIDATED, HISTORICAL, INFERRED or UNKNOWN. Never run a command from the secret-dump list in `servidor/mudanca-segura`.
4. For each gap, decide: document only, or fix. A fix follows `servidor/mudanca-segura`: backup or snapshot first, change, health check, automatic rollback when unhealthy.
5. A test copy of a workflow, job or service gets its own cursors, continuation points, queues and output targets. List every piece of state the test writes; each one must be test-only before it runs.
6. Log every production fix with `node scripts/autonomy.mjs log "<what>" "<how to undo>"` and a decision row with phase `fix`.
7. Update the documentation chapter with what was observed or changed and its evidence tag, scan the diff for secrets, and commit it in the documentation folder on the server (local repository, no remote).
8. Run the Done Predicate check again on the server, record the result with phase `verify`, and reply.

## Step notes

Script paths are relative to the harness home. Log rows with `node scripts/log-decision.mjs <phase> "<decision>" "<why>" "<evidence>" "<result>"`.

**Step 1.** The profile is user data and stays on this machine. Run every server command through the alias, for example `ssh <alias> '<command>'`, with `-o BatchMode=yes` so a password prompt fails instead of hanging.

**Step 3.** Prefer the checks the documentation already names (health endpoints, `docker ps` state, last run times, backup listings). Read container state with filtered formats (`docker ps --format '{{.Names}} {{.Status}}'`), never with full inspect output, which prints environment variables.

Every review also checks the host's post-quantum readiness: SSH key exchange, TLS groups and the versions of the crypto libraries. Use the checklist in `core/skills/security-review/SKILL.md`, section "Post-quantum readiness". Read the versions and effective settings, for example `ssh -V`, `openssl version` and the effective `KexAlgorithms`. Record gaps with their evidence tag.

**Step 4.** Fix only what the evidence shows is broken. Deleting data or backups is never part of a fix; move aside and keep instead. If no safe backup is possible, document the gap and stop for the user. An SSH or TLS change can lock everyone out. Before applying it:

- validate the configuration (`sshd -t` for SSH);
- keep the current session open;
- prove that a new connection works before you close the old one.

Turning on hybrid post-quantum algorithms must not remove what current clients need.

**Step 5.** This is the core rule that test state never shares production state (`core/principles/separate-before-serializing-shared-state.md`). A test that advances the production cursor changes what production does next and does not undo itself.

**Step 7.** The documentation folder is a local git repository. Before the first commit there, add a `.gitignore` for secret files and scan the tree for secret-looking values; a value found is moved to the vault reference the documentation policy names, never committed. Use one commit per review with a message that names the chapters touched.

## Reply

- What was checked on the server and what state it is in, in plain words.
- What was fixed, the backup taken, the health check result and how to undo it.
- The documentation commit on the server (hash and chapters).
- What is still UNKNOWN or needs the user.

## Source

- Written for gifisi-harness from the user's server review request of 2026-12-02 and the server documentation's own reading guide, evidence tags and secret policy.
- Backup-first and rollback guards follow `core/principles/make-operations-idempotent.md` and `core/principles/prove-it-works.md`.
