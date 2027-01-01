# Accounts by bank login (2026-12-31)

**Decided by:** the accounts-by-login PR's builder, from the ease-of-use audit (audit_ux3, finding 19), Dec 31, 2026.

## Decision

The Accounts screen lists **bank logins**, not accounts. A login is one sign-in at a bank through Plaid (a Plaid item): Chase with its checking and its card, or Venmo on its own. Each login shows once, under its bank's name, with its one state (login-state.ts), why, and its one action: Retry, Reconnect or Disconnect. Under it, each account on it with its payments so far and any rows Tab couldn't read. A second login at the same bank is numbered in the order connected ("Chase", "Chase 2"), so no two logins share a name on the card, its buttons or Sync now's words.

The server reads it that way too: `loginsFor` (lib/server/plaid/accounts.ts) returns each login with its accounts (`LoginView`), so the state is worked out once per login instead of copied onto every account.

**Sync now's note** is made from each login's state right after the sync (`syncNotice`, components/accounts/sync-words.ts). The sync route answers with the login exactly as `loginsFor` reads it, the same reading the rows get on refresh. So "Up to date: nothing new yet." appears only when every login asked is up to date; a login still pulling its history says "Still pulling Chase's history."; one that failed, needs a sign-in or can't sync says so by its bank's name.

## Why

- Sync, sign-in and disconnect all act on a login, never one account, so the state belongs to the login. Shown on each account, one Chase problem read as two problems with two Retry buttons, and Disconnect appeared on each account though it always takes them all.
- The audit saw "Up to date: nothing new yet." beside accounts still "Pulling your … history…". The old note came from the sync route's answer ("it worked, 0 new"), a second source that ignored whether the history was complete. Wording the note from the same state the rows show means they can't disagree.
- Reading the login back after the sync (rather than waiting for the page to refresh) gives the note that state at once, with no moment where an old state could be worded.

## Worked example

Chase (Checking ··0193 and Sapphire ··4821) and Venmo. Plaid has a moment with Chase; you tap Sync now. The note says "Chase didn't sync. Tab tries again on its own." The Chase card says "Couldn't sync", why, and one Retry, over its two accounts; Venmo's card says "Sign in again to keep syncing" with Reconnect. Later, with Chase's first pull still coming in, Sync now says "Still pulling Chase's history.", and Chase's card says "Pulling your Chase history…". Disconnect on the Chase card asks "Disconnect Chase?" and names both accounts.
