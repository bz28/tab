# Tab's agent tools

What's in this folder (this index lives here, not in `commands/`, so it doesn't become a `/README` command):

| Path | What it is |
|---|---|
| `commands/review.md` | `/review`: the review **loop**. A cold reviewer plus skeptics per finding (2 for money, privacy, secrets or CI security; 1 for UI or wording), fix every confirmed finding with a pinned test, until a round comes back clean (cap 4). |
| `commands/audit.md` | `/audit`: a deep parallel audit of the whole codebase, sharded from the live tree, verified by 2 skeptics per finding, tiered P0–P3. |
| `workflows/review-loop.js` | One review round (run by `/review`), with Tab's finance, privacy and UI checklists. Adapted from Veradic's. |
| `workflows/deep-audit.js` | The audit's engine (run by `/audit`). Adapted from Veradic's. |
| `skills/` | Vendored UI skills, each with its upstream license and a `SOURCE.md` (repo, commit, what changed): `web-design-guidelines` (Vercel's rules), `improve-animations` and `emil-design-eng` (Emil Kowalski's motion rules), `shadcn` (adding and styling components). |
| `../DESIGN.md` | The design brief every UI change follows: Paper and Night tokens, type, money format, words, forms, motion, touch targets. |
| `../.mcp.json` | The shadcn MCP server (shadcn's documented setup), to search and view components. Run the `add` commands it gives you in `apps/web`, where `components.json` lives. |

**From Ben's `ben-dev-loop` plugin, not this repo:** `/plan`, `/implement`, `/autopilot`, `/debug`, `/explain-simple`, `/ui`, and the `dev-loop` chain that ties them together (plan → approval → autopilot → review loop → explain-simple). They are not copied here so there's one version of each. If a personal command in `~/.claude/commands/` has the same name as one here, it wins: remove or rename it to use Tab's.

Run the workflows by **scriptPath** (`.claude/workflows/review-loop.js`); named-workflow lookup does not find this folder.

Every command follows `CLAUDE.md`: the five rules, the privacy rules, and the git workflow.
