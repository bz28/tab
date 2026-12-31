# A login's state, stored once and read everywhere (2026-12-30)

**Decided by:** the accounts-state PR's builder, from the all-flows audit (Accounts: "failures say try again and then disappear"), Dec 30, 2026.

## Decision

Each bank login has one state, worked out in one place (`apps/web/src/lib/plaid/login-state.ts`, `loginState`) from what's stored on it: **ok** (and "Up to date" only if a sync worked in the last 25 hours), **pulling** its history, **checking now** (a sync is running), **sign in again**, **failed** (why in words, and when it last tried), or **disconnected**. Accounts, Home's and Activity's banner, Sync now and the daily sync all read it. A state stays until a later sync changes it: only a sync that works clears a failure.

What's wrong is stored as the code the last sync stopped on (`plaid_items.sync_error`, with `sync_error_at`); `syncing_since` says a sync is running. The old `status` column (ok / login_required) is gone: "sign in again" is just `ITEM_LOGIN_REQUIRED` (or another sign-in code) there, so there are never two answers to "what's wrong".

Every code is sorted once (`errorKind`):

| Kind | Codes | What you see | What Tab does |
| --- | --- | --- | --- |
| temporary | Plaid's 5xx, rate limits, timeouts, the network, a bank that's down, a failed save, any code Tab hasn't met | "Couldn't sync", why, Retry | Tries again on its own (pings and the daily sync) |
| needs you | ITEM_LOGIN_REQUIRED, a locked login, new consent… | "Sign in again to keep syncing", Reconnect (Plaid's update mode) | Leaves it alone until you sign in |
| permanent | a token Tab can't decrypt (`TOKEN_UNREADABLE`), a login Plaid no longer has | "Can't sync any more", why, Disconnect | Never tries again |

**Disconnect always works.** Tab clears the login's token and marks it disconnected whatever Plaid says, and never shows Plaid's part as an error. Giving up access at Plaid comes first. If Plaid can't be reached (a temporary code), the revoke is **owed**: the encrypted token moves to `plaid_revokes_owed` (owner only; the app role can't touch it) and the daily sync tries again until Plaid takes it, then forgets the token. If no try ever could work (a token Tab can't read), that's logged with its code (`item.revoke_failed`). A second connection Tab refuses as a duplicate (F2) is given up the same way. Rows already synced stay unless you choose to delete them (rule 1), and the sheet says which before you confirm.

## Why

The audit found a failed Sync now said "didn't finish, try again", while the cards stayed green "Up to date" (last synced 22 days earlier), and a reload made the error disappear. The root cause: a failure was kept only when Plaid itself refused. A token Tab couldn't decrypt threw before that point, so nothing was kept, and Disconnect and Sync now treated it as temporary: "Try again", forever, and an account that could never be disconnected.

- **One stored fact, one reader.** Keeping the code (not a kind or a message) means the meaning can't disagree with the cause, and the words can improve without a migration. Every way a sync can stop (Plaid, the token, saving) goes through one function (`failed` in `sync.ts`), so none of them can be missed again.
- **Unknown codes are temporary.** A code Tab hasn't met is retried, not given up on: the worst case is a "Couldn't sync" that keeps saying so, with its time, not a login abandoned for a blip.
- **Disconnect is the user's way out, so it can't depend on the thing that's broken, and it can't leave Plaid's access live.** Plaid Items don't expire on their own and only the access token can remove one, so a revoke that failed for now keeps the token (encrypted, apart from the login, so deleting the history doesn't lose it) until a retry works. Making you wait or retry instead would put Plaid's outage on you.

**Left open:** after "Can't sync any more", connecting the same bank again is refused while its kept history is in Tab (the duplicate rule, F2), so you choose Delete history to connect it again. Moving a kept history onto a new login is a later change.

## Worked example

Chase's saved token was encrypted with an old key. The morning sync can't read it: `sync_error = TOKEN_UNREADABLE` at 7:00 AM. Accounts shows Chase Checking: "Can't sync any more · Last synced Dec 8", then "Tab can't read its saved access to this login any more. Disconnect it, then connect the bank again. Last tried Dec 30, 7:00 AM.", with Disconnect; no Retry, and Sync now leaves it out. Home says "Chase can't sync any more. Accounts ›". A reload shows the same. Disconnect → Keep its history: the token is cleared, the login moves to No longer syncing with its payments kept, and the log has `item.revoke_failed … code: TOKEN_UNREADABLE`. Plaid itself was never asked.
