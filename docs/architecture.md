# How Tab fits together

The system map: the parts, how a tap and a bank sync travel through them, and what keeps your data private. What each part does inside is in its README (linked at the bottom); what the app does for you is in [how_it_works.md](how_it_works.md).

A PR that changes how the parts connect updates this page.

## The map

Solid boxes exist on `main` today. Dashed boxes are coming, labelled with their PR.

```mermaid
flowchart TB
  subgraph web["apps/web"]
    S["Screens<br/>shell, sign-in, Accounts (real, with Plaid's window, Sync now),<br/>Home, Insights, To review (cards), Activity (+ Add), a row, Categories,<br/>Split, Link, a share, People on your saved data"]
    V["Each screen's view<br/>lib/server/screens: readScreen(key)"]
    A["Server actions and /api routes<br/>behind withAuth / authedAction"]
    W["The one write path<br/>lib/server/labels"]
    TP["Transfer pairing: runPairing<br/>(the sync calls it; findPairs on demand)"]
    Seed["seed:december<br/>(screens and the demo)"]
    Auth["Better Auth<br/>passkeys + invite code"]
  end
  L["packages/ledger<br/>money math, pure"]
  F["packages/fixtures<br/>the made-up December"]
  DB["packages/db<br/>schema, withUser, token encryption"]
  PG[("Postgres<br/>row-level security")]
  P["Plaid sync<br/>webhook, daily sync, connect"]
  Plaid(["Plaid"])

  S --> A
  A -->|"a change"| W
  A -->|"a screen's read (readScreen)"| V
  V -->|"your whole state, once per request (readTab)"| DB
  V -->|"the screen's numbers, and its slice"| L
  W -->|"apply + check()"| L
  W -->|"write + history, as the user<br/>(and rows you add: provider manual, versioned)"| DB
  S -. "sign in" .-> Auth --> DB
  DB --> PG
  Plaid --> P -->|"raw rows, as that user (withUser)"| DB
  P -->|"carry labels, as sync"| W
  P -->|"after rows arrive"| TP
  TP -->|"findTransfers (pure rules)"| L
  TP -->|"pairs, who: sync"| W
  F -->|"built on its types;<br/>its tests run the math"| L
  F --> Seed -->|"rows as the bank would send them;<br/>labels through the write path"| W
  F -->|"December, through<br/>Plaid's sandbox"| Plaid

  classDef planned stroke-dasharray: 5 5
```

Accounts reads the database. Every screen gets only what it shows, never your whole history ([decision](decisions/2026-12-31_screens_read_what_they_show.md)): each page reads its screen's view on the server, as you (`Screen`, `readScreen(key)`, [lib/server/screens](../apps/web/src/lib/server/screens/README.md)): the rows on it and what their numbers read (a slice of your state: those rows, every row one step from them and their refunds, `lib/labels/slice.ts`), To review's queue and drafts (every screen counts them), and the screen's own numbers, worked out there by the ledger over your whole state (`readTab`, read once per request and shared by the layout's read and the page's): Home's for its period, Insights' for its month or year (numbers only, no payments: each breakdown is the ledger's `yourSpendBy`, the rows' own `rowTotals` added up by category, place or month, and each number opens Activity for its payments through the `counts`, `category`, `own`, `groups`, `place` and date filters, [decision](decisions/2026-12-31_insights.md)), Activity's list for its filters, a page at a time (`moreActivity` for the next, after the last row drawn; `activityCount` for the Filters sheet's "Show N payments"), a row's screen, To review (and every share someone still owes on, which a money-in card offers), Categories' counts. The layout reads today in New York once (`todayIn`), handed to every screen by `TodayProvider` so every date's words, "this year" and Activity's This week agree between the server and the browser; `lib/dates.ts` is the one way a date is written. Screens change things only through the write path's actions, and after each one the store reads the screen on screen again, by its key, never more (PR 8); a history list asks for a row's changes (or your categories', the newest few), each with whether Undo works on it now, worked out on the server. The browser never adds up every row: lint refuses the ledger's whole-history sums in `components/` and `lib/tab/`. Split, Link, a share's sheet and People are pages that read your state on the server; opened from a screen in Tab, Split, Link and a share show as a sheet over it instead, through the layout's `@sheet` slot (Next's intercepting routes: the same server content, a bottom sheet on a phone, a side panel on a laptop), and opened by their address they are pages ([decision](decisions/2026-12-29_paper_redesign.md)); the sheets ask the write path's `preview` action what an edit would do (planned and checked, nothing saved) and save through the same actions, then re-read the page and the layout (read into the page's one store, `show` and `replace`, and To review's drafts are read again through its queue) (PR 9). To review's suggestions (who to pre-tick on a card, who's paying you back and for which shares) are `@tab/ledger`'s, stored nowhere: who to pre-tick is worked out on the server over your whole history (`suggestSplits`, in each screen's read), who's paying you back in the browser from the screen's slice with the drafts planned in (`suggestPayback`); the lists a money-in card picks from (every purchase, every charge) are read as saved when one is on screen (`moneyIn`; the Link sheet's come with it) and the drafts are laid on the few rows they touch (`lib/labels/lists.ts`). A card's answer is a **draft**, saved per row in `review_drafts` by the `saveDraft` / `clearDraft` actions (no history, nothing that counts reads it; `readTab` carries your drafts with whether each still stands, `draftStatus`), and **Confirm** (`confirm`, with `previewConfirm` for the summary's numbers) sends the drafts you keep through the write path as one batch (`applyUnits`, one history entry per card), and Save's Undo (`undoSave`) undoes that batch in one transaction (`undoAllIn`, an undo entry per card) and puts the answers back as drafts; while any draft waits, the layout's `UnsavedBar` (and Home's bar, the sidebar, Activity's rows, a row's screen and a person's page) says so from the same read, with Save ([decision](decisions/2026-12-31_unsaved_answers.md)); the sync moves a draft with its row's labels (`carryDrafts`) ([decision](decisions/2026-12-31_review_drafts.md)). The payback lists outside To review (the Link sheet, a person's Paid me back) read the same drafts planned on the screen's slice in the browser (`plannedState`), to show a share that's only drafted, never to link it; money in whose card in To review is its payback card opens it from Link (`linkHref`) ([decision](decisions/2026-12-31_drafted_shares.md)). **+ Add** (Activity, and Home on a laptop) adds a row of your own for money your bank won't show: the `addRow`, `editRow` and `deleteRow` actions go through the write path like any change, which stores it as a row of provider "manual" on no account, versioned on every change (`persist.ts`), and the ledger counts it in no spend total (`countsInSpend`) ([decision](decisions/2026-12-31_rows_you_add.md)). **Payee rules** (a type or category for every payment with one payee) are one slot each (`payee_rules`), made, edited and deleted through the write path with history (`lib/labels/rules.ts`); the ledger applies them as rows are read (`effectiveLabels`: your labels, then a rule, then the bank's map, then the as-is type), so nothing is written per row and every screen, total and To review sees the same answer; Rules and a rule's page are their own screen keys (`rules`, `rule`), and a rule's preview is worked out on the server (`previewRule`, `rulePreview`) ([decision](decisions/2027-01-01_payee_rules.md)). A row's screen whose row moved to another version (a change, an Undo) follows it there, worked out from the row's history (`RowGone`). Rows carry the merchant's logo when the bank sent one: `loadState` reads that one field of the stored JSON in the database, https only, never the JSON itself. `readTab` also carries your friends' Venmo usernames (yours only) for Home's Remind, and the names people go by as a payment's sender (`person_names`, one person per name, written only by the write path as a slot, with history; `senderMatch` reads them) ([decision](decisions/2026-12-31_sender_names.md)). A row the sync couldn't match to one pending row on its own (two could be it, E4) is a question `readTab` works out on every read (`pendingPicks`); your answer goes through the `pickPending` action, as a `carryOver` through the write path. The screens stay current on their own: the layout renders with a stamp of everything they show (`freshness`), and a client piece (`components/app-shell/live-data.tsx`) polls `/api/plaid/status` (every 3 seconds while a bank's history is still coming in, every 10 otherwise, and when you come back to the tab) and refreshes the layout's data and the page's when the stamp moves (read into the page's one store, never while a change or draft is on its way); the same stamp names the logins still pulling their history, for Home's and Activity's banner ([decision](decisions/2026-12-29_live_screens.md)). Data routes: `/api/me` and `/api/plaid/*` (link-token, exchange, reconnected, disconnect, status, sync (Accounts' Sync now and Retry, once a minute per login), all signed in; webhook and daily-sync, public behind Plaid's signature and `CRON_SECRET`; Vercel Cron GETs daily-sync once a day). `pnpm --filter @tab/web seed:december` loads the made-up December into a fake user straight from `packages/fixtures`; `pnpm --filter @tab/web plaid:december` loads it into Plaid's sandbox and records the replies; `pnpm --filter @tab/web demo` serves the production build and loads the same December into each new account ([demo.md](demo.md)).

## A tap's path: splitting a charge

You split Lilia's $48 dinner with Alex on the Split sheet (PR 9). As you choose, the sheet asks `preview` for the shares (the same planning and checks, nothing written); Save sends the change below.

```mermaid
sequenceDiagram
  actor You
  participant Screen as Split sheet
  participant Action as Server action (authedAction)
  participant Path as Write path
  participant Ledger as packages/ledger
  participant PG as Postgres (as you, RLS)

  You->>Screen: Split evenly with Alex
  Screen->>Action: splitEven(row, [Alex])
  Action->>Action: signed in? (no: refused)
  Action->>Path: change, for you
  Note over Path,PG: one transaction, as you (withUser)
  Path->>PG: lock your writes, load your state
  Path->>Ledger: splitEven, then check()
  alt check() finds a problem
    Ledger-->>Path: the problem
    Path-->>Action: the reason, nothing saved
    Action-->>Screen: the reason
  else sound
    Path->>PG: write the patches + one history row
    Path-->>Action: the history entry + anything that came loose
    Action-->>Screen: the entry
    Screen->>Action: readScreen(this screen's key)
    Action-->>Screen: this screen's rows and numbers (computed by the ledger)
    Screen-->>You: you $24, Alex owes $24
  end
```

Undo reads the history row and writes its "before" back through the same path, checked the same way ([its README](../apps/web/src/lib/server/labels/README.md)).

## How bank data gets in

Built in PR 5 ([the sync's README](../apps/web/src/lib/server/plaid/README.md)); transfer pairing, its last step, in PR 6 ([how it works](pairing.md)).

```mermaid
flowchart TB
  W["Plaid's sign-in window<br/>(in the browser)"] -->|"one-time public token"| X["/api/plaid/exchange:<br/>swap it for an access token"]
  X --> E["encryptToken<br/>→ plaid_items"]
  H["Plaid's signed ping<br/>(/api/plaid/webhook)"] --> J["syncItem: reads the token as owner,<br/>pulls every page"]
  SN["Sync now / Retry on Accounts<br/>(/api/plaid/sync, once a minute per login;<br/>no billed /transactions/refresh)"] --> J
  DS["Daily safety sync, Vercel Cron<br/>(/api/plaid/daily-sync): every login its own unit,<br/>four at a time; answers what each did, 500 if one failed"] --> J
  E --> J
  J --> DC["Tab's starting categories,<br/>once per user, as sync"]
  DC --> R["Raw rows, written as that user<br/>with the new cursor: stored as they came,<br/>a change is a new version"]
  R --> C["Carry labels to the<br/>posted or new version"]
  C --> PW["through the write path in one batch,<br/>as sync, with history"]
  PW --> T["Pair transfers: runPairing<br/>pairs through the write path, who: sync<br/>(ties are derived on every read)"]
  T --> V["To review, from your start date (a week before you connected)<br/>(paired transfers and card payments skip it; a tie, or a pending row<br/>two dropped ones could be, waits for your pick)"]
  J --> HS["The login's history status and last error<br/>(Accounts; Home's banner; the stamp the screens poll)"]
```

- Plaid's first pull takes minutes and arrives through pings: right after connecting a sync usually finds nothing (NOT_READY), which is a normal "pulling", not an error.
- The access token never reaches the browser, and the app's own role can't read it back; only the sync and the connect routes do, as the owner, for the signed-in user's own item (F2, I2).
- A ping not signed by Plaid starts nothing (F3). The daily sync needs `CRON_SECRET`.
- A sync's work grows with what Plaid sends, not with your history: rows, carries and pairs go in batches, and the write path's whole-state checks run once per batch, not once per change; a Plaid call stops after 30 seconds, and one login's failure is its own (E11–E13, [decision](decisions/2026-12-30_sync_speed.md)).
- Rows keep Plaid's JSON in `raw`; the database refuses any edit except marking a row removed (with when the bank dropped it, `removed_at`, set once: [D15](decisions/2027-01-01_dropped_pending_pairs.md)) or superseded by its next version ([decision](decisions/2026-12-28_modified_rows.md)).
- A row's name is read once, where rows are read (`loadState`, through `lib/row-name.ts`): a Venmo row's note comes out of its name, and who a Venmo or Zelle row is with (`party`) is what the money-in sender match reads. The stored row stays as sent ([decision](decisions/2026-12-30_people_and_money_in.md)).
- Each login has one state (ok, pulling, checking now, sign in again, failed, disconnected), worked out in `lib/plaid/login-state.ts` from the code its last sync stopped on (`plaid_items.sync_error`, with when, and `syncing_since`); every way a sync stops keeps its code there, and only a sync that works clears it. Accounts, Home's and Activity's banner (through `freshness`), Sync now and the daily sync read it; error codes are sorted once into temporary, needs you and permanent ([decision](decisions/2026-12-30_login_state.md)).
- Disconnect always works: it revokes Plaid's access first (Plaid down: the revoke is owed, its encrypted token kept in `plaid_revokes_owed`, which only the owner can touch, and the daily sync retries it; a token Tab can't read: logged with its code, never shown), clears the login's token, then keeps the history or deletes it through `delete_plaid_item_history`, which runs as the owner but only for the signed-in user's own item ([decision](decisions/2026-12-29_plaid_sync.md), [L10](decisions/2026-12-30_login_state.md)).

## Where it runs

Vercel builds `apps/web` from the workspace and serves it; Neon is the Postgres. Only production builds deploy (`ignoreCommand` skips previews, which would otherwise reach the production database); a production build migrates first, through Neon's direct URL. At runtime the app uses Neon's pooled URL. The whole setup, every env variable and the checks after a deploy: [deploy.md](deploy.md).

```mermaid
flowchart LR
  Push["push to main"] --> Build["Vercel build:<br/>db:deploy (migrate, unpooled), next build"]
  Build --> App["The app on Vercel"]
  Cron["Vercel Cron, daily"] -->|"GET /api/plaid/daily-sync<br/>Bearer CRON_SECRET"| App
  Bank["An OAuth bank's site"] -->|"back to /accounts?oauth_state_id"| App
  App -->|"pooled"| Neon[("Neon Postgres")]
  Build -->|"direct"| Neon
```

## How your data stays private

```mermaid
flowchart LR
  B["Browser"] -->|"passkey<br/>(+ invite code to sign up)"| A["Better Auth"]
  B --> G["Every screen: requireUser<br/>every route: withAuth<br/>every action: authedAction"]
  G -->|"signed out"| N["/sign-in or 401"]
  G -->|"signed in"| U["withUser: role tab_app,<br/>app.user_id = you"]
  U --> PG[("Postgres RLS:<br/>only your rows")]
  A -->|"owner connection,<br/>Better Auth only"| PG
```

- **Sign-in:** passkeys only, no passwords. A new account needs the invite code (`SIGNUP_CODE`), checked in a POST body and never stored ([decision](decisions/2026-12-28_sign_in_and_walls.md)).
- **Every door is checked:** signed-in screens sit under a layout that sends you to `/sign-in`; every `/api` route uses `withAuth` and every server action `authedAction`. The I5 sweep test fails if one doesn't. Public: `/sign-in`, Better Auth's `/api/auth/*`, and `/design` (made-up data only).
- **The database is the last wall:** user work runs as the `tab_app` role with your id set for that transaction only, and row-level security shows and accepts only your rows (I1). That holds on Neon, whose owner login bypasses row-level security: `tab_app` can't, and owns nothing (K5). The owner connection, which RLS doesn't limit, is used by Better Auth, migrations, the seed (to make its users) and the Plaid sync, only to find a Plaid item and read its token. The sync job writes each user's rows through `withUser`, like everything else done for a user.
- **Plaid tokens** are encrypted with AES-256-GCM (`PLAID_TOKEN_KEY`), and `tab_app` can't select the column.
- **No secrets in the repo:** they come from env (`.env.example` lists names only), and gitleaks scans every push and PR, plus the whole history weekly (I4).

## Where to find things

| Folder | What it is |
| --- | --- |
| [`apps/web`](../apps/web/README.md) | The app: screens, API routes, server actions |
| [`apps/web/src/lib/server`](../apps/web/src/lib/server/README.md) | Sign-in and the wrappers every route and action goes through |
| [`apps/web/src/lib/server/labels`](../apps/web/src/lib/server/labels/README.md) | The one write path, its actions, reading, and the December seed |
| [`apps/web/src/lib/server/screens`](../apps/web/src/lib/server/screens/README.md) | Each screen's view, worked out on the server: only what it shows |
| [`packages/ledger`](../packages/ledger/README.md) | Money math on whole cents, no I/O, clock or randomness |
| [`packages/fixtures`](../packages/fixtures/README.md) | The made-up December every test and seed uses |
| [`packages/db`](../packages/db/README.md) | Tables, migrations, row-level security, token encryption |
| [`docs/pairing.md`](pairing.md) | Transfer pairing: the same money counted once, ties you pick |
| [`docs`](how_it_works.md) | How it works, [test cases](test_cases.md), [decisions](decisions/README.md) |
| [`.claude`](../.claude/README.md) | `/review` and `/audit`, and the workflows they run |
| `.github` | CI (draft checks, full suite), secret scan, Dependabot, PR template |
