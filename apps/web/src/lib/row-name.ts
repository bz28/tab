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
 * Both are read as a person would write them (`displayName`: "SAM P PARK" is
 * "Sam P Park"), here and only here, so every screen, list and offer says a
 * name one way ("Add 'Sam P Park' as a new person" under "Sam P Park paid
 * you"). Matching a name never depends on its case (`sameName`).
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
  const read = readName(name.trim(), account);
  return { ...read, name: displayName(read.name), party: read.party === null ? null : displayName(read.party) };
}

function readName(trimmed: string, account: "venmo" | "checking" | "credit"): RowName {
  if (account === "venmo") {
    const at = trimmed.indexOf(' "');
    const person = at === -1 ? "" : trimmed.slice(0, at).trim();
    if (!person || !trimmed.endsWith('"') || trimmed.length < at + 3) return { name: trimmed, note: null, party: VENMO_OWN.test(trimmed) ? null : trimmed };
    const note = trimmed.slice(at + 2, -1).trim();
    return { name: person, note: note || null, party: person };
  }
  const zelle = ZELLE.exec(trimmed);
  const party = zelle?.[1]?.trim() || null;
  return { name: trimmed, note: null, party, ...(party ? { via: "Zelle" as const } : {}) };
}

/**
 * A name as a person would write it, where the bank shouts: "MORGAN DIAZ" → "Morgan Diaz", "VENMO PAYMENT" → "Venmo
 * Payment". A name with any lowercase letter is left exactly as it is (its capitals are on purpose: "BofA", "IKEA
 * Brooklyn"). For reading only: the row itself is never changed (rule 1).
 */
export function displayName(name: string): string {
  if (/\p{Ll}/u.test(name) || !/\p{Lu}{2}/u.test(name)) return name;
  // Each word's first letter, after a space, a dash, a slash, "&", ".", "(", a quote, a card reader's "*" or "#". After an
  // apostrophe only in a name's own prefix, O', D' or L' before a word (O'Brien, D'Angelo, L'Occitane): one short
  // list, never a guess, so a possessive or a contraction keeps its case (Joe's, I'll, We're, Dunkin').
  return name
    .toLowerCase()
    .replace(/(^|[\s\-/&.(*#"])(\p{Ll})/gu, (_, before: string, letter: string) => before + letter.toUpperCase())
    .replace(/(^|[\s\-/&.(*#])([ODL]['’])(\p{Ll})(?=\p{Ll})/gu, (_, edge: string, prefix: string, letter: string) => edge + prefix + letter.toUpperCase());
}
