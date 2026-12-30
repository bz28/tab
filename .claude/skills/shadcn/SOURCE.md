# Source

From https://github.com/shadcn-ui/ui, folder `skills/shadcn/`, at commit `00d00f6a6c64c5854dcfa5be1351d9f00c57383c` (fetched 2026-12-29). `LICENSE.md` is that repo's: MIT, Copyright (c) 2023 shadcn.

Copied unchanged except for the version pin (below): `cli.md`, `customization.md`, `design-system.md`, `design-system-page.md`, `mcp.md`, `registry.md`, `rules/*.md`, `assets/showcase/*`.

Changed (one place, besides the version pin): `SKILL.md`'s "Current Project Context". Upstream runs `npx shadcn@latest info --json` as a shell command every time the skill loads. Tab doesn't run network code on load, and that command would run at the repo root, where there is no `components.json`. It now tells you to run `cd apps/web && pnpm dlx shadcn@4.24.1 info --json` yourself.

Not vendored: `evals/`, `agents/openai.yml` (other tools), the logo PNGs, and `scripts/showcase-coverage.mjs` (a script; `design-system.md` mentions it for building a design-system page, which Tab doesn't need).

For Tab: `components.json` is in `apps/web/`, so run shadcn commands there (`cd apps/web && pnpm dlx shadcn@4.24.1 add <name>`). The MCP server (`.mcp.json`) is shadcn's documented setup.

Pinned (Tab): every `shadcn@latest` in the files above (upstream's own wording), and the skill's pre-approved commands, now name `shadcn@4.24.1`, the same version `.mcp.json` runs, so no unreviewed release runs without a prompt. Bump all of them together.
