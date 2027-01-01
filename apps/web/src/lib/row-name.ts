/**
 * How a row's name is read: the one definition every screen, search and the
 * sender match use. The stored row is never changed (rule 1); this runs as
 * Tab reads it (`loadState`).
 *
 * - **Venmo** puts its note inside the name (`Sam Park "pizza 🍕"`), with no
 *   merchant name or counterparty. The name is the text before the first
 *   ` "`; the note is what's quoted after it, up to the name's closing quote
 *   (quotes inside the note stay in it). The row then reads as the person.
 * - Venmo's own rows (a transfer to your bank, a fee, money added: "Standard
 *   transfer to Chase", "Instant transfer fee") are Venmo's words, not a
 *   person, so they name no one.
 * - **A bank's Zelle row** names the person in its words ("Zelle from Alex
 *   Chen", "Zelle payment to ALEX CHEN 12345ABCD"): the row keeps its name,
 *   and the person it's with is read out of it.
 *
 * `party` is who the money went to or came from, when the name says: the
 * money-in card matches it to your people by exact name, never by a guess.
 *
 * A person's name is read as a person writes it (`personCased`: a sender the bank shouts, "SAM P PARK", is "Sam P
 * Park"), here and only here, so every screen and offer says it one way ("Add 'Sam P Park' as a new person" under
 * "Sam P Park paid you"). A merchant's name is never changed: it's Plaid's merchant name when it sends one (cased
 * as the merchant writes it, stored as the row's merchant at sync), else the bank's own text, as sent ("AMC",
 * "CVS", "MTA*NYCT PAYGO"). Matching a name never depends on its case (`sameName`).
 */
export interface RowName {
  /** What the row is called on every screen. */
  name: string;
  /** A Venmo row's note, read out of its name. */
  note: string | null;
  /** The person the money is with, as the row names them (none: the row doesn't say). */
  party: string | null;
  /** How a bank row that names a person says the money moved: "Zelle" (a Venmo row's account already says Venmo). */
  via?: "Zelle";
}

/** A bank's reference after a Zelle name: a run of 8 or more letters and digits with a digit in it, or "conf#…"/"ref…". */
const ZELLE = /^zelle(?:\s+payment)?\s+(?:from|to)\s+(.+?)(?:\s+(?:(?=[A-Za-z0-9]*\d)[A-Za-z0-9]{8,}|conf(?:irmation)?\s*#.*|ref(?:erence)?\s*#.*))?\s*$/i;

/** Venmo's own wording for its rows that aren't with a person. */
const VENMO_OWN = /\b(?:transfer|fee|cash ?out|add(?:ed)? (?:money|funds))\b/i;

export function readRowName(name: string, account: "venmo" | "checking" | "credit"): RowName {
  const trimmed = name.trim();
  if (account === "venmo") {
    const at = trimmed.indexOf(' "');
    const person = at === -1 ? "" : trimmed.slice(0, at).trim();
    // Without Venmo's "Name "note"" shape it may be a purchase (Venmo's card, "CVS"): its words as sent, never re-cased.
    if (!person || !trimmed.endsWith('"') || trimmed.length < at + 3) return { name: trimmed, note: null, party: VENMO_OWN.test(trimmed) ? null : trimmed };
    // A person paid or was paid: the row reads as them, as a person writes their name.
    const note = trimmed.slice(at + 2, -1).trim();
    const who = personCased(person);
    return { name: who, note: note || null, party: who };
  }
  // A bank's Zelle row keeps the bank's words ("Zelle from SAM P PARK"); the person read out of them is "Sam P Park".
  const zelle = ZELLE.exec(trimmed);
  const party = zelle?.[1]?.trim() || null;
  return { name: trimmed, note: null, party: party === null ? null : personCased(party), ...(party ? { via: "Zelle" as const } : {}) };
}

/**
 * A person's name as a person would write it, where the bank shouts: "MORGAN DIAZ" → "Morgan Diaz", "SAM P PARK" →
 * "Sam P Park". A name with any lowercase letter is left exactly as it is (its capitals are on purpose: "McKenzie",
 * "DeShawn"). Only ever a person's name (a Zelle or Venmo sender): a merchant's capitals can be its name ("AMC",
 * "CVS"), so a merchant is never run through this. For reading only: the row itself is never changed (rule 1).
 */
export function personCased(name: string): string {
  if (/\p{Ll}/u.test(name) || !/\p{Lu}{2}/u.test(name)) return name;
  // Each word's first letter, after a space, a dash, a slash, "&", ".", "(", a card reader's "*" or "#". After an
  // apostrophe only in a name's own prefix, O', D' or L' before a word (O'Brien, D'Angelo, L'Occitane): one short
  // list, never a guess, so a possessive or a contraction keeps its case (Joe's, I'll, We're, Dunkin').
  return name
    .toLowerCase()
    .replace(/(^|[\s\-/&.(*#])(\p{Ll})/gu, (_, before: string, letter: string) => before + letter.toUpperCase())
    .replace(/(^|[\s\-/&.(*#])([ODL]['’])(\p{Ll})(?=\p{Ll})/gu, (_, edge: string, prefix: string, letter: string) => edge + prefix + letter.toUpperCase());
}
