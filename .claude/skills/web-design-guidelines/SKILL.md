---
name: web-design-guidelines
description: Review Tab's UI code against Vercel's Web Interface Guidelines (accessibility, focus, forms, animation, typography, content, touch, dark mode). Use when reviewing a UI diff, a screen or a component, or when asked to "review my UI", "check accessibility" or "audit design".
argument-hint: <file-or-pattern>
---

# Web Interface Guidelines (for Tab)

Check UI code against Vercel's Web Interface Guidelines, then against Tab's own brief.

## How to review

1. Read [references/command.md](references/command.md): the full rule list and the output format, vendored unchanged from Vercel's MIT-licensed guidelines (see `SOURCE.md`). Don't fetch rules from the network.
2. Read `DESIGN.md` at the repo root. Where it is stricter or more specific than the guidelines, it wins (money format, words, Tab's motion and reduced-motion choices).
3. Read the files asked for (or the UI files in the diff: `apps/web/src/**`, CSS). Read each one end to end.
4. Report each problem in the terse `file:line` format that `command.md` describes. Where it says `$ARGUMENTS`, use the files or pattern you were given.

## What it covers, in short

In our own words (the rules themselves are in `command.md`):

- **Accessibility:** icon-only buttons have a label, every field has a label, actions are buttons and navigation is a link, decorative icons are hidden from screen readers, async updates are announced politely, headings go in order.
- **Focus:** every focusable thing shows a visible ring (`:focus-visible`); focus is never lost or hidden behind a sticky bar.
- **Forms:** the right input type and autocomplete, paste never blocked, labels you can click, submit stays enabled until the request starts, errors sit next to their field and the first one gets focus on submit.
- **Animation:** honor reduced motion, animate only transform and opacity, never `transition: all`, motion can be interrupted.
- **Typography and content:** real ellipsis (…), curly quotes, tabular numbers where figures line up, text that wraps or truncates instead of overflowing, empty and long-content states handled.
- **Touch and layout:** no double-tap zoom delay, safe areas respected, no accidental horizontal scroll, `overscroll-behavior: contain` in sheets.
- **Dark mode and theming:** `color-scheme` set, native controls match the theme.
- **Anti-patterns to flag:** zoom disabled, `outline: none` with no replacement, `<div onClick>` for navigation, images without sizes, hard-coded date or number formats.

## Where this came from

Vercel's `web-design-guidelines` skill (github.com/vercel-labs/agent-skills) does the same job. That repo has no license file, so it isn't copied here; this SKILL.md is our own, and it reads the MIT-licensed guidelines file it points at. Details in `SOURCE.md`.
