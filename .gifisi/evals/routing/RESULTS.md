# Routing designs for packs, measured 2026-12-02

Run: `node .gifisi/evals/routing/measure.mjs <repo> <labels.json|holdout.json> <servidor-index.json|servidor-index-tuned.json>`

## Sets

- `labels.json`: 50 real prompts from this machine's Claude Code and Codex transcripts. Labeled and frozen before any design ran (sha256 of the unscrubbed file `0d8916ef…`). Includes 9 server prompts, most of which never say "servidor", 17 replies that must not force a route, and the 12:07 message that the gate sent to Bug fix because of one "erro" (`erro-golden.txt`).
- `holdout.json`: 24 more real prompts, mostly long multi-part messages. They were labeled blind after the first run and before any design ran on them (sha256 `e59508ad…`).
- After the runs, names were scrubbed for this public repo: client systems, a colleague, the ERP vendor and a disk letter. Labels did not change.

## Designs

All of them run in code inside the gate. None adds router text, so the agent pays the same gate output, about 128 tokens per turn on average. The difference between them is ranking only.

- **B0**: production today, core routes only.
- **K**: pack keywords merged into the same ranking as core signals.
- **G**: core first. The pack wins only if its score is at least the core score. The user's literal rule applies: one weak word with no runner-up gives "none".
- **S**: G plus overlap with the pack summary text.
- **KD**: K, but one single-word hit inside a long message (over 40 words of the user's own text) with no other hit gives "none". This rule was designed after the first run on `labels.json`.

## Results (strict = label, lenient = label or accepted, false = routed to a wrong place)

| Set / index | B0 | K | G | S | KD |
|---|---|---|---|---|---|
| labels, frozen index: strict/lenient/false | 19/31/2 | 26/36/2 | 23/33/2 | 23/33/2 | 26/36/2 |
| holdout, frozen index | 11/16/4 | 9/14/6 | 12/15/5 | 12/15/5 | 13/16/4 |
| labels, tuned index | 19/31/2 | 26/37/1 | 23/34/1 | 23/34/1 | 26/37/1 |
| holdout, tuned index | 11/16/4 | 11/16/4 | 17/20/0 | 17/20/0 | 17/20/0 |

Tuned index: the generic keywords `whatsapp` and `backup*` were dropped and replaced by "backup do servidor", after they caused false routes ("Me avisa no WhatsApp quando terminar"). These rows are tuned on the data they are scored on.

## Findings

1. **The summary text adds nothing.** S equals G in every row. Packs route by keywords. The summary is for the agent once a pack is chosen.
2. **The user's literal rule costs real cases.** G loses "Pause até amanhã", "Por qual motivo aconteceu esse erro?" and the order-collector question. The narrower rule (KD, only in long messages) keeps them. It still sends the 12:07 message to "none" when no pack is installed (B0 says Bug fix, KD with core only says none), and all 18 core golden prompts still pass.
3. **False routes come from the pack index, not the ranking.** Generic words in a pack index ("whatsapp", "backup") take over ordinary messages. Pack keywords must be specific, and each pack ships negative golden prompts that must route elsewhere.
4. **One false route remains:** the 12:07 message itself goes to `servidor`, because it asks to "look at the server documentation and make a review pack". This is recorded, not hidden.
5. **Most misses are core Portuguese signal gaps** ("corrija", "conserta", "problema", "melhorar"). No pack design changes them. They are a separate follow-up.

## Pick

KD: pack keywords merged into the gate ranking, with the long-message weak-word rule. Pack indexes follow the specificity rule and ship negative golden prompts.
