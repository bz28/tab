/**
 * Every term in the app and its one-line meaning: the word list in
 * docs/how_it_works.md, in one place. Each ⓘ (InfoTip) reads from here, and a
 * test keeps this file and the doc word for word the same.
 */
export const glossary = {
  row: { term: "Row", aside: "a transaction", meaning: "One transaction, exactly as your bank or Venmo sent it" },
  share: { term: "Share", meaning: "The part of a row that's one person's. Unsplit rows have one share: yours" },
  yourSpend: { term: "Your spend", meaning: "Your shares only. What things really cost you" },
  totalPaid: {
    term: "Total paid",
    meaning:
      "Everything that left your bank, card or Venmo for purchases: your spend + paid for others. Matches your statements; paybacks never change it",
  },
  paidForOthers: { term: "Paid for others", meaning: "Other people's shares that you paid for" },
  owedToYou: {
    term: "Owed to you",
    meaning:
      "Paid for others, plus friends' shares of payments you added and what they owed before Tab, minus what's been paid back. A balance as of today, so it doesn't change when you look at a different month",
  },
  paidBack: {
    term: "Paid back",
    meaning: 'Money a friend returned: linked to their share, or marked "paid in cash"',
  },
  onMe: { term: "On me", meaning: "You decide a friend doesn't owe their share; it becomes your spend" },
  link: { term: "Link", meaning: "Attaching money that came in to the share(s) it pays back" },
  payback: { term: "Payback", meaning: "Money in that's linked to shares, or waiting to be (\"$X left\")" },
  transfer: {
    term: "Transfer",
    aside: '"between my accounts"',
    meaning: "Money moving between your own accounts (a card payment, Venmo funded by Chase). Never counted",
  },
  beforeTab: { term: "Before Tab", meaning: "What someone owed you from before your start date in Tab. Their paybacks pay it off like a share" },
  pending: { term: "Pending", meaning: "A charge your bank shows but hasn't finished. It counts now, marked Pending until the bank finishes it" },
  toReview: { term: "To review", meaning: "New rows waiting for you to check them" },
  toSort: { term: "To sort", meaning: "Payments with no category yet, from your start date on. Older ones stay as the bank labeled them" },
  xLeft: { term: '"$X left"', meaning: "The part of a payment that isn't linked to any share yet" },
  plaid: {
    term: "Plaid",
    meaning: "The service that connects to your bank, read-only. Your bank password never reaches Tab",
  },
  passkey: { term: "Passkey", meaning: "Signing in with Face ID or Touch ID instead of a password" },
  addedByYou: {
    term: "Added by you",
    meaning: "A payment you added for money your bank won't show, like cash. It's there to split and link paybacks to; it's never in your spend, which counted the money when it left your bank",
  },
  rule: { term: "Rule", meaning: "Sets the type or category of every payment with one payee, unless you changed that payment yourself" },
} as const satisfies Record<string, { term: string; aside?: string; meaning: string }>;

export type GlossaryTerm = keyof typeof glossary;
