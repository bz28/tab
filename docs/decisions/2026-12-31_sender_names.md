# Who sent a payment: "Who is this?", and the names people go by (2026-12-31)

**Decided by:** Ben, Dec 31, 2026 (a Venmo from a name that wasn't anyone's, and no way to say who it was); built by the sender-names PR's builder.

## Decision

Money in shows its sender as the bank names them, with **Who is this?** when Tab doesn't know them: a search of your people (the people picker's search) and **Add "Name" as a new person**, the name changeable before adding. This replaces the free-text "From" field on the money-in card and the Link sheet. Once a payment from a name is saved as someone's payback, Tab **remembers** that name is them (`person_names`), so the next payment from it matches them by itself, and the card says so: "Sam P is Sam Park · Change". A person's page lists the names they go by, each with Remove (`forgetName`).

## Why

The root cause was that the sender match had one rule, the person's exact name, and nothing could teach it another. Typing a different name in "From" did nothing for the next payment, and a typo silently made a new person. The fix teaches the match itself: one table, one rule (`senderMatch` in `@tab/ledger`: a remembered name first, then the exact name, nothing fuzzy), and one way to write it (the write path).

- **Remembered with the payback, not separately, and only when you said who sent it.** A payback's `from`, or a link's `sender` (both from "Who is this?" on money in), remembers the payment's sender name for that person, in the same change: its history line says "· Sam P is Sam Park", and Undo takes both back. So on the card the choice is an answer like everything else, not saved until Save. A link made from someone's share or their page says nothing about who sent the money (a friend may pay for another), so it teaches nothing.
- **Never another person's own name.** "Jordan Lee" stays Jordan's even if you say Alex sent a payment from it (`teachesName`, one rule the write path and the screen share, so the screen never promises to remember what won't be).
- **Only a person's name.** Only `party` (Venmo's sender, a Zelle name) is remembered, never a bank's own words ("Mobile deposit"), which also isn't offered as someone new.
- **One person per name.** `name_key` (case and spaces aside) is unique per user; picking someone else moves the name. A remembered name wins over an exact name, since it's what you said, and a person's own name is theirs: someone new or a rename that takes a remembered name clears it in the same change (`ownName`), and the write path's whole-state checks (`invalid`) refuse any other way to break it, Undo included ("Sam P is someone of yours now, so payments from that name can't go back to Sam Park"), as they refuse a name pointing at someone who's gone.
- **Stored like everything else.** A `senderName` slot through the write path (patches, history, Undo), row-level security on `person_names`, one migration. It also drops `people.aliases`, a column nothing ever wrote or read, so there is one place for a person's other names.

## Worked example

A Venmo +$30.00 from "Sam P". The Link sheet: "From Sam P, as the bank names them. Who is this?". Type "sam", tap Sam Park: "Sam P is Sam Park · Change, Tab remembers this when you save what they paid you back for". Tick Ticketmaster (Sam owes $70.00), Save: "Sam paid you back $30.00 for Ticketmaster", history "… · Sam P is Sam Park". The next Venmo from "Sam P", +$20.00, opens in To review as "Sam P is Sam Park" and asks "Is this Sam paying you back?" with his $40.00 left on Ticketmaster.
