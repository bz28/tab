# To review's card layout: a tab on the phone, the day first, skips last, faces that stay put (2026-12-31)

**Decided by:** Ben (standing rule: no smart suggestions; ordering plainly is fine), Dec 31, 2026; the ease-of-use audit's batch 4 (findings 7, 8, 12, 17, 18, 27, 28, 30), built by its builder.

## Decision

- **To review is a tab on the phone**, with the queue's count (the same number the laptop's sidebar and Home show), the way back into a half-done run. The phone's bar holds five places, the most a bottom bar should: **Home · Activity · To review · People · Insights**. Accounts & settings (Categories inside it, as before) is a gear in Home's header on a phone; the laptop's sidebar keeps every place (orchestrator's call, Jan 1, 2027, once Insights made six).
- **The day first, the account short.** A card's line under its name reads "Wed, Dec 2 · Chase ··4821": the day, then the bank and its last four (Venmo is just "Venmo", no digits: its number means nothing to anyone; a payment you added says so). A person's name the bank sends in capitals reads as written ("MORGAN DIAZ paid you" → "Morgan Diaz paid you"); a name with any lowercase keeps its own capitals. A merchant's name is never re-cased ("AMC" stays "AMC"; [2027-01-01](2027-01-01_walkthrough_fixes_a.md)). Only how it reads changes: the row itself never does (rule 1).
- **Skipped cards go last for the sitting.** Skip sends a card after every other card, marked **Skipped** in the list. Closing and coming back starts on the next card, never the one you couldn't answer. A sitting is this browser tab (sessionStorage): a new tab starts fresh. Answering a skipped card, or opening it from the list, un-skips it.
- **One face order for the sitting, most split with first.** The faces (and their 1–9 keys) come from one order for every card: by how many rows you split with each person, then the latest, then as listed (`splitOrder`, over your whole history). It's frozen when the sitting starts, so a Save mid-run moves no one, and someone you add goes last. A pre-ticked face stays ticked where it is and no longer jumps to the front. The card says "Most split with first".
- **A card picked from the laptop's list takes the keys:** focus moves into the card, so ↵ answers it instead of clicking the list item again.
- **More options for this payment comes back to To review:** the payment's screen honors `back`, labeled "‹ To review", to the same card. Only To review's own address is followed.
- **One counter.** "Card 1 of 118", "118 to do" and the progress bar are gone. One counter remains: "118 to do · 2 not saved yet". On a phone it opens the list; on a laptop it's the list's heading.
- **The laptop list says each card's day**, then what its answer will do, or Skipped.
- **Keys that match the card.** Each card lists only its own keys ("1–3 tick shares" only over shares to tick), then ← back · → skip · Esc close.

## Why

The audit's phone had no way back into To review but Home's bar, cut the date off every card ("BofA Customized Cash Rewards ·772…"), put the same unanswerable card first on every visit, and reshuffled the faces from card to card, so a number key picked a different person each time. Each fix takes a guess or a second truth out: one count everywhere, one order for the faces, one counter, and hints built from the card itself.

## Worked example

Tap To review (118) on the phone. The first card, Los Tacos No. 1, reads "Wed, Dec 2 · Chase ··4821". The faces run Alex, Sam, Jordan ("Most split with first"), the same on every card. Skip Morgan's Zelle: it goes to the end of the list, marked Skipped, and coming back in this tab starts on the card after it. On a laptop, click the 5th card in the list and press ↵: that card is answered.
