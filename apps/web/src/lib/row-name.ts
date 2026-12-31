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
    if (!person || !trimmed.endsWith('"') || trimmed.length < at + 3) return { name: trimmed, note: null, party: VENMO_OWN.test(trimmed) ? null : trimmed };
    const note = trimmed.slice(at + 2, -1).trim();
    return { name: person, note: note || null, party: person };
  }
  const zelle = ZELLE.exec(trimmed);
  const party = zelle?.[1]?.trim() || null;
  return { name: trimmed, note: null, party, ...(party ? { via: "Zelle" as const } : {}) };
}
