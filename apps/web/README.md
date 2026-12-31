# @tab/web

The Tab app: Next.js screens, the API routes, and passkey sign-in. Every screen and API route sits behind sign-in (except `/sign-in`, Better Auth's `/api/auth/*`, and the `/design` showcase, which shows only made-up data), and anything that touches data runs as the signed-in user, so Postgres only ever shows that user's rows.

```mermaid
flowchart LR
  B["Browser"] -->|"/sign-in, /api/auth/*"| A["Better Auth (passkeys)"]
  B -->|"screens"| L["(app)/layout: requireUser"]
  B -->|"/api/…"| W["withAuth → 401 if signed out"]
  L --> U["asUser → withUser"]
  W --> U --> D[("Postgres, RLS")]
  A --> D
```

- `src/app/(app)/` — the signed-in screens (Home, To review, Activity, People, Accounts); To review (`review/`, `components/review/`) is one card at a time from Home's bar, its suggestions from `@tab/ledger` ([decision](../../docs/decisions/2026-12-30_review_cards.md)); its answers wait, not saved yet, until Save, and every screen says so (`components/app-shell/unsaved-bar.tsx`, the tag in Activity, `components/activity/row-draft.tsx`, `components/people/person-unsaved.tsx`; [decision](../../docs/decisions/2026-12-31_unsaved_answers.md)); Home is the period at a glance (`components/home/`), every number tapping through to what's behind it; the layout sends signed-out visitors to `/sign-in`. Split, Link and a share's sheet are pages under a row (`activity/[rowId]/split`, `/link`, `/share/[personId]`); opened from a screen they show as a sheet over it instead (`(app)/@sheet`, intercepting routes; `components/sheets/routes.tsx` reads each once for both, `sheet-route.tsx` draws the sheet). People and a person's card are `people/`, with Request on Venmo (`lib/venmo.ts`) ([docs/screens.md](../../docs/screens.md)).
- `src/components/activity/added-row-sheet.tsx`, `added-row-section.tsx` — + Add (Activity, and Home on a laptop): a payment your bank won't show, and on its screen Change and Delete (only rows you added); a row's screen whose row moved to another version or was deleted works out where from its history (`RowGone`) ([decision](../../docs/decisions/2026-12-31_rows_you_add.md)).
- `src/components/accounts/connect-first.tsx` — empty Home and Activity: what will show up, and Connect a bank right there (Plaid's window). `src/components/people/all-square.tsx` — a friend's card at $0.00 after a payback: the count down and the check, once.
- `src/components/people/people-picker.tsx` — "Who was this for?", one picker on the review card and the Split sheet: the four you split with most, See all N, and Find someone… (`src/lib/people.ts`: any part of a name, case and accents aside), with Add "Name" as a new person ([decision](../../docs/decisions/2026-12-31_people_picker.md)).
- `src/components/avatar.tsx` — friends' faces and merchants' tiles (the bank's logo, else an initial), one color per name; the look's tokens are in `src/app/globals.css` (Paper, and Night for dark).
- `src/components/sheets/` — the Split, Link and share sheets: they ask the server's `preview` for every amount as you edit and save through the write path's actions, with Undo, then read the page and the app's store again. A row's screen opens them: Split, each share, and Link on money in.
- `src/app/sign-in/` — sign in with a passkey, or create an account with the invite code.
- `src/lib/server/` — sign-in and the request wrappers ([its README](src/lib/server/README.md)); `labels/` is the one write path.
- `src/lib/labels/` — the write path's pure core: every change, planned with the ledger and turned into exact patches.
- `scripts/seed-december.ts` — `pnpm --filter @tab/web seed:december` loads the made-up December into a fake user.
- `scripts/default-categories.ts` — `pnpm --filter @tab/web categories:backfill` gives everyone who signed up before them Tab's starting categories (each once; the next sync does it too).
- `vercel.json` — how Vercel installs, builds (migrations first; previews skipped, K1 in `src/vercel-json.test.ts`) and runs the daily sync ([docs/deploy.md](../../docs/deploy.md)).
- `scripts/demo.ts` — `pnpm --filter @tab/web demo` builds and serves the app and gives every new account the made-up December ([docs/demo.md](../../docs/demo.md)).
- `e2e/fixtures.ts` — every screen test starts signed in as a fresh fake user; `test.use({ signedIn: false })` opts out.
- `e2e/december.ts` — for screens that show money: each test gets a fresh made-up December in its account (`scripts/e2e-december.ts` wipes and reloads it), and finds rows by fixture name.
- `src/lib/tab/` — the screens' store: the latest `readTab`, and every change sent through the write path's actions ([its README](src/lib/tab/README.md)).

Tests: C1–C16, B3, G1–G13 and I1 for every action (`src/lib/server/labels/`, with Postgres), I5 (route sweep), J1 (`e2e/sign-in.spec.ts`), J7 (its People half included) and the screen parts of H1–H5 (`e2e/home.spec.ts`), J4, J5, the split half of G11 and the screen parts of B1, B2, B4, B5, C6, C9, C10, C12–C16, H3 (`e2e/split-link.spec.ts`, each test on a fresh made-up December from `e2e/december.ts`), J9–J11 (`e2e/redesign.spec.ts`: a sheet over To review's card, sheets over the screen, Request on Venmo), J3 and M4–M7 (`e2e/review.spec.ts`, `e2e/activity.spec.ts`: To review card by card), M8 (`e2e/sync-now.spec.ts`: Sync now), J8 (screens; `e2e/polish.spec.ts` checks every screen fits, ends above the bottom bar, has 44px tap targets on a phone, shows every amount with its cents, and no label runs past its button's edge), E4's card (`e2e/activity.spec.ts`), Q13–Q17 (`e2e/added-rows.spec.ts`: + Add, split, link, change and delete a row you added), S1 (`src/lib/people.test.ts`), S2–S6 (`e2e/people-picker.spec.ts`: the people picker), S7 (`src/components/people/add-person.test.tsx`, `src/components/sheets/split-add-person.test.tsx`, P39 in `e2e/home-numbers.spec.ts`), S8 (`src/lib/server/labels/sheets.test.ts`, `src/lib/people.test.ts`), and U1–U6 (`e2e/unsaved.spec.ts`: answers not saved yet on every screen, Save and Discard on a payment's screen, Save's Undo; `src/components/activity/row-draft.test.tsx`; U1, U4, U5 in `src/lib/tab/review.test.ts`; U2, U6 in `src/lib/tab/store.test.tsx` and `provider.test.tsx`; U6 in `src/lib/server/labels/drafts.test.ts`). The e2e run needs Postgres, `SIGNUP_CODE` and `AUTH_SECRET` (CI makes throwaway ones; locally they come from `.env.local`).
