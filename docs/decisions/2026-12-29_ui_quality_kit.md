# The UI quality kit: a design brief, vendored skills, and a UI checklist in review (2026-12-29)

**Decided by:** Ben approved the spec, 2026-12-29; built by the UI-polish PR's builder.

## Decision

- **`DESIGN.md`** at the repo root is the brief every UI change follows (in Impeccable's DESIGN.md format): who Tab is for, the Paper and Night tokens read from `globals.css`, type, spacing, radius, the money format, words, forms, motion, 44px targets, phone first, light and dark.
- **Vendored skills** in `.claude/skills/`, each with its upstream license and a `SOURCE.md` (repo, commit, what changed): Vercel's Web Interface Guidelines, Emil Kowalski's `improve-animations` and `emil-design-eng`, and shadcn's own skill. Only MIT content is copied. Vercel's `agent-skills` repo has no license file, so its skill isn't copied: our own SKILL.md points at the MIT guidelines file instead. Impeccable is credited, not vendored (its skill needs its own scripts to run).
- **`.mcp.json`** adds shadcn's MCP server in shadcn's documented form; its commands run in `apps/web`.
- **The review loop's cold reviewer has a UI checklist** next to the finance and privacy ones, and reads `DESIGN.md` and the two skills whenever the diff touches `apps/web/src` or CSS.

## Why

Agents kept making the same small UI mistakes (an amount without cents, a disabled Save, an ⓘ mid-sentence, a placeholder left on screen). Rules written down once, and checked by the loop that already runs on every PR, catch them before Ben does. Copying the rules (with their licenses) instead of fetching them keeps reviews repeatable and offline.

## Worked example

A PR changes the Split sheet so Save stays greyed out until Alex's and Sam's shares add up to $65.00, and Sam's share shows as "$32.5". The round-1 reviewer reads `DESIGN.md` and flags two UI findings: a disabled submit (it should stay pressable and say "$0.50 still to split") and an amount without cents (it should be "$32.50"). One skeptic each confirms them; the builder fixes both, pins each with a screen test, and round 2 comes back clean.
