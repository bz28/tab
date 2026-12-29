# Screens

Each screen, what it's for, and how you move through it. Screenshots come from the Playwright run (`UPDATE_DESIGN_SHOTS=1 pnpm --filter @tab/web test:e2e`), on the fake December.

## Split, Link, a share, People (PR 9)

Split is who's in a row and how it's split; Link is where money that came in goes; a share's own sheet is how one person's part ends (linked, paid in cash, on me, or left open); People is who owes you, as of today. Every amount on them comes from the server: as you edit, the sheet asks the write path what the change would do (`preview`, nothing saved), and Save sends the same change for real, with Undo.

```mermaid
flowchart LR
  R["A row<br/>(PR 8's row screen)"] -->|Split| S["Split<br/>Even · Custom · Just me · Not mine"]
  S -->|tap a person| Sh["Their share<br/>link a payment · paid in cash · on me · leave open"]
  S -->|"✕ Remove → a payback comes loose"| F["Flag: Relink it"]
  F --> L["Link<br/>a person (oldest first) · pick purchases · not a payback"]
  R -->|money in: Link| L
  P["People<br/>owed to you, today"] --> C["A person's card<br/>paid for · paid back · on me · owes you"]
  C -->|a share| Sh
  C -->|a payback| L
  S & Sh & L -->|preview as you edit, then Save| W["one write path → history → Undo"]
```

- **Split** (`/activity/[rowId]/split`): Even (to the cent), Custom (Save waits until the amounts add up and shows the gap), Just me, Not mine. Add someone (pick, or type someone new), ✕ to remove: from the saved split their share spreads across everyone left, you included, in proportion, and a payback that paid it comes loose, flagged with **Relink it**.
- **Link** (`/activity/[rowId]/link`, on money in): apply it to a person, their oldest shares first, each piece shown, with **Change an amount** to edit one by hand; or pick purchases with amounts (filled in the order you tick them); or "not a payback", which makes it Income. "$X left" shows as you go; Save waits on "$X over". What it's already linked to can be unlinked, and the $X left can be counted as income.
- **A share** (`/activity/[rowId]/share/[personId]`): what they owe, what's settled (each can be taken off), and how it ends: link a payment (money in from any account, theirs first, newest first), paid in cash, on me ("now your spend"), or leave it open.
- **People** (`/people`) and **a person** (`/people/[personId]`): one number per person, owed to you as of today (all time); the card adds it up ("$150.00 − $140.00 = $10.00 owed"), with on me shown apart, and every share and payback with them below, newest first, each one tappable.

Wiring: PR 8's row screen opens Split and Link from its shares and links summary; until it lands, People and the loose flags open them.

Tests: J4, J5 and the screen parts of B1, B2, B4, B5, C6, C10, C12–C16, H3 in `apps/web/e2e/split-link.spec.ts`; what the sheets read and the preview in `apps/web/src/lib/server/labels/sheets.test.ts`.

| | Phone | Laptop |
| --- | --- | --- |
| Split: removing Jordan | ![](design/split-remove-phone.png) | ![](design/split-remove-laptop.png) |
| Split: his payback came loose | ![](design/split-loose-phone.png) | ![](design/split-loose-laptop.png) |
| Link to a person | ![](design/link-person-phone.png) | ![](design/link-person-laptop.png) |
| Link: one piece changed by hand | ![](design/link-pick-phone.png) | ![](design/link-pick-laptop.png) |
| People, before | ![](design/before-people-phone.png) | ![](design/before-people-laptop.png) |
| People | ![](design/people-owed-phone.png) | ![](design/people-owed-laptop.png) |
| A person | ![](design/person-phone.png) | ![](design/person-laptop.png) |
