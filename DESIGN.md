---
name: Tab
description: Paper and ink. Calm, clear, beautiful money between friends.
colors:
  paper: "#f6f3ee"
  paper-raised: "#fffdf9"
  paper-deep: "#ece6dc"
  ink: "#1c1a17"
  ink-soft: "#2b2823"
  ink-muted: "#665f56"
  rule: "#e9e3d9"
  field-edge: "#ddd5c8"
  money-in: "#2f6b4f"
  money-in-soft: "#e2ece5"
  waiting: "#7a4b07"
  waiting-soft: "#f5e6cc"
  danger: "#a8332a"
  danger-soft: "#f6e2dd"
  night: "#0e0f12"
  night-raised: "#17191e"
  night-deep: "#23262d"
  night-ink: "#ecedef"
  night-ink-muted: "#9fa3ac"
  night-money-in: "#5fc795"
  night-waiting: "#ffc46b"
  night-danger: "#ff8a80"
typography:
  display:
    fontFamily: "Instrument Serif, ui-serif, Georgia, serif"
    fontSize: "2.5rem"
    fontWeight: 400
    lineHeight: "2.75rem"
    letterSpacing: "-0.02em"
    fontFeature: "tnum"
  heading:
    fontFamily: "Instrument Sans, ui-sans-serif, -apple-system, sans-serif"
    fontSize: "1.5rem"
    lineHeight: "2rem"
  title:
    fontFamily: "Instrument Sans, ui-sans-serif, -apple-system, sans-serif"
    fontSize: "1.0625rem"
    lineHeight: "1.5rem"
  body:
    fontFamily: "Instrument Sans, ui-sans-serif, -apple-system, sans-serif"
    fontSize: "0.9375rem"
    lineHeight: "1.375rem"
  caption:
    fontFamily: "Instrument Sans, ui-sans-serif, -apple-system, sans-serif"
    fontSize: "0.8125rem"
    lineHeight: "1.125rem"
rounded:
  sm: "8px"
  md: "10px"
  lg: "14px"
  xl: "18px"
  pill: "9999px"
spacing:
  tight: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "24px"
components:
  button-primary:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.paper}"
    rounded: "{rounded.pill}"
    height: "40px"
  button-secondary:
    backgroundColor: "{colors.paper-deep}"
    textColor: "{colors.ink-soft}"
    rounded: "{rounded.pill}"
    height: "40px"
  card:
    backgroundColor: "{colors.paper-raised}"
    textColor: "{colors.ink}"
    rounded: "{rounded.xl}"
---

# Design System: Tab

The brief every UI change follows. Tokens live in `apps/web/src/app/globals.css` (that file wins if they ever differ); this says how to use them. Format after [Impeccable](https://github.com/pbakaus/impeccable)'s DESIGN.md brief (Apache-2.0). Review tools: `.claude/skills/` (web-design-guidelines, improve-animations, emil-design-eng, shadcn).

## Overview

**Creative North Star: "A notebook on good paper."** Tab is for Ben first: one person checking what things really cost him and what friends owe, mostly on a phone, a minute at a time. It should feel **calm, clear, beautiful**: warm paper and ink, one big number per screen, friends as colored faces, nothing shouting. Money isn't good or bad, so spending stays ink; only money in is green.

**Key Characteristics:**
- Phone first (390px wide), then laptop. Light ("Paper") and dark ("Night") both, following the device.
- One accent: the money-in green, also used for links in text. Amber only where something waits for you (To review, "$X left", a pick).
- Every text color passes 4.5:1 on its background (the J8 tests check it).

## Colors

### Neutral
- **Paper** (#f6f3ee) is the page; **Paper raised** (#fffdf9) is a card or sheet; **Paper deep** (#ece6dc) is a quiet button or a selected chip.
- **Ink** (#1c1a17) is text and the main button; **Ink muted** (#665f56) is secondary text.
- **Night** (#0e0f12, never pure black) with **Night ink** (#ecedef) in dark mode.

### Primary
- **Money in** (#2f6b4f; night #5fc795): paybacks, refunds, income, and links in text. Nothing else is green.

### Named Rules
**The Amber Waits Rule.** Amber (#7a4b07 on #f5e6cc; night #ffc46b) means "this needs you". If nothing is waiting, there is no amber on the screen.
**The Token Rule.** Use the semantic classes (`bg-card`, `text-muted-foreground`, `text-positive`, `text-attention`), never raw hex or Tailwind palette colors, never a manual `dark:` color.

## Typography

**Display:** Instrument Serif (`hero` utility) for the big number on a screen, cents set smaller. **Body:** Instrument Sans for everything else. Both served by the app (`next/font`).

### Hierarchy
- **Display** (2.5rem / 2.75rem, -0.02em, tabular): one per screen, the number that matters.
- **Heading** (1.5rem), **Title** (1.0625rem), **Body** (0.9375rem), **Caption** (0.8125rem). Use the `text-display` … `text-caption` classes, not arbitrary sizes.
- Text fields are 16px on a phone, so iOS doesn't zoom in.

### Money
**The Cents Rule.** Every amount goes through `formatCents` / `<Money>` / `<HeroMoney>` (`apps/web/src/lib/money.ts`): integer cents in, always shown with cents ("$12.00", never "$12"), so whole dollars never sit beside cents. Tabular numbers so columns line up. Money out uses the true minus "−" (U+2212), not a hyphen; "+" only where a sign helps. Never build an amount string by hand, and never use floats.

## Layout

Phone first at 390px: one column, 16px side padding, 8–12px between related things, 24px between sections (Tailwind's 4px steps). Nothing overflows at 390px: long names and merchants truncate or wrap, amounts never wrap (`whitespace-nowrap`). On a laptop the same content widens into a list beside its detail; Split, Link and a share open as a bottom sheet on a phone and a side panel on a laptop.

**The Thumb Rule.** On a touch screen every control is at least 44px (`tap` grows the control, `hit` grows only the tap area of a small one). A mouse keeps the denser 40px layout.

## Elevation & Depth

Mostly flat: tonal layers (paper, paper raised, paper deep) and hairline rules (#e9e3d9) instead of shadows. Sheets sit over a scrim (ink at 45%, black at 60% at night).

## Shapes

Gently rounded (14px base radius; cards 18px). Buttons and chips are pills. Friends are circles with their initial in their own color; a merchant is its bank logo, or its initial on a tile.

## Components

shadcn/ui (new-york) restyled with these tokens; add components with the shadcn skill or MCP (`cd apps/web && pnpm dlx shadcn@4.24.1 add <name>`), use their variants before custom styles.

- **Buttons:** ink pill for the one main action; quiet pill for the rest. A press gives a little (`press`: 0.97 for 160ms, ease-out), not on things used constantly.
- **Forms:** start with a sensible default (the full amount, an even split, today). **Never disable the submit button**: let it be pressed and say what's missing. Errors appear only after someone tries (submit or leaving the field), next to the field, in plain words.
- **Terms:** a term from the word list is a dotted-underlined word you tap (or hover) to see its one-line meaning from `lib/glossary.ts`. Not an ⓘ icon in the middle of a sentence; an ⓘ belongs only beside a heading or a label on its own.
- **Notices:** every change can be undone; a notice with Undo stays 5 seconds; no "are you sure?" dialogs.

## Motion

From Emil Kowalski's rules (`.claude/skills/improve-animations/RULES.md`): animate only what helps you follow a change; UI motion under 300ms (sheets and notices are the documented exceptions); ease-out for anything entering or leaving (Tab's curve `cubic-bezier(0.22, 1, 0.36, 1)`), never ease-in; only transform and opacity; never `transition: all`; every animation can be interrupted mid-way (a sheet you drag follows the finger and can be caught). **Reduced motion means instant**: `globals.css` cuts every animation and transition to 0.01ms when the device asks for less motion, and nothing may undo that.

**The one celebration:** settling up (a friend's card at $0.00 after a payback) is rare and plays once per payment, so it gets Emil's first-time delight budget: the balance counts down in 600ms and its circle scales and fades in over 250ms, and 150ms into that the check's tick starts drawing, over 350ms (`stroke-dashoffset` on a 24px icon). Nothing else in the app goes past 300ms.

## Voice

Plain, short, friendly words; say what happened and what to do next. Use Tab's words exactly (CLAUDE.md): Share, Your spend, Total paid, Paid for others, Owed to you, Paid back, On me, Link, Payback, Transfer ("between my accounts"), Pending, To review, "$X left"; types Spending, Income, Transfer, Payback, Refund. **Never:** true spend, cash out, fronted, forgive, net out. "Row" is a word for code and docs; on screen say the charge, the payment, or the merchant's name. "$X left" is the name of the idea; on screen show the real amount ("$12.00 left"), never the placeholder. Fake data only in screenshots: Alex, Sam, Jordan, the made-up December.

## Do's and Don'ts

### Do:
- **Do** check every screen at 390px and laptop width, in light and dark, before asking for review.
- **Do** show money only through `<Money>` / `<HeroMoney>`, with cents and tabular numbers.
- **Do** give every touch control 44px and every icon-only button an `aria-label`.

### Don't:
- **Don't** disable a submit button, or show an error before someone has tried.
- **Don't** use green for anything but money in, or amber for anything that isn't waiting for you.
- **Don't** add motion over 300ms for UI, ease-in curves, or motion that ignores reduced motion.
- **Don't** put an ⓘ mid-sentence, a placeholder like "$X left" in a label, or "rows" in copy.
