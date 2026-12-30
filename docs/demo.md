# The demo

Tab's production build on the made-up December: Chase Checking, a Chase Sapphire card and Venmo, with friends Alex, Sam and Jordan. Everything you see is fake.

## Run it

```bash
pnpm install
pnpm --filter @tab/web demo            # build, then serve on PORT (default 3000)
pnpm --filter @tab/web demo --no-build # serve the last build
```

It needs a Postgres and five values, from the environment or `apps/web/.env.local` (names in `.env.example`): `DATABASE_URL`, `AUTH_SECRET`, `AUTH_URL` (the address you open the demo at; passkeys only work there), `SIGNUP_CODE` (the invite code) and `PLAID_TOKEN_KEY`. Plaid keys aren't needed: the demo's December is already loaded, so connecting a real bank isn't part of it.

```mermaid
flowchart LR
  D["pnpm demo"] --> M["apply migrations"] --> B["next build"] --> S["next start"]
  D --> W["every 2 s: an account with no rows<br/>gets the made-up December"]
  W --> DB[("Postgres")]
  S --> DB
```

`scripts/demo.ts` does it: migrations, `next build`, `next start`, and while it runs, any account with no rows yet gets the same December `seed:december` loads (rows as the bank sent them, some already split, linked and paired, through the write path with history).

## Sign up and sign in

1. Open the demo. You land on **Sign in**.
2. Tap **New here? Create an account**. Enter any name, an email (it's only a name for the account; nothing is sent) and the **invite code** you were given.
3. Tap **Create account with Face ID / Touch ID** and let your phone or laptop save the passkey. No password.
4. Home opens. If it says "Connect a bank", wait two seconds and refresh: December is loading into your new account.

Next time, tap **Sign in with Face ID / Touch ID** on the same device (or one your passkeys sync to).

## Click through

1. **Home**: December's *your spend*, *total paid* and *paid for others*, by category, and the tiles. Tap any ⓘ for what a word means. Tap a number: Activity opens on exactly the rows behind it, and its totals match.
2. **To review** (Home's bar → **Start**, or R on a laptop): one card at a time. Money out asks *Who was this for?* (tap faces to split evenly, an amount to set it by hand); money in asks *Is Alex paying you back?* with his open shares ticked. The main button saves and shows the next card, with Undo for 5 seconds. Two of the cards ask something else:
   - **Which one is the same money?** Two $32 Venmos could match one Chase row: pick one and they count once, or tap Neither.
   - **Which pending charge became this one?** Two Death & Co pending tabs ($30 and $34, each split with Sam) could each have become the $36 row: pick one and its split moves over, or tap Neither.
3. **A row**: tap *Ticketmaster*. Change its category or type, or tap **Split**: tick people, try even and custom amounts, remove Jordan and watch his share spread. Every change is in the row's **History**, with Undo.
4. **Link**: tap a Venmo from Alex. Link it to Alex (oldest shares first) or pick purchases; change any piece by hand. What isn't linked stays as "$X left"; Home's **Left to link** tile shows what's waiting.
5. **People**: what each friend owes you today. Tap Alex: paid for Alex, paid back, on me, and every share and payback behind them.
6. **Accounts**: **Sync now** checks each bank login right away (once a minute). **Categories**: rename, merge, archive, and map the bank's words to yours.
7. Switch your device to dark mode, or open it on your phone: every screen is made for both.

Sign out from Accounts.
