import * as fc from "fast-check";
import { describe, expect, test } from "vitest";

import { personCased, readRowName } from "./row-name";

const venmo = (name: string) => readRowName(name, "venmo");

describe("N1 a row's name: a Venmo row's person and note read apart, and who a Zelle row is with", () => {
  test("N1 Venmo: the person is before the first quote, the note is what's quoted", () => {
    expect(venmo('Sam Park "Pizza night 🍕"')).toEqual({ name: "Sam Park", note: "Pizza night 🍕", party: "Sam Park" });
    expect(venmo('Jordan Lee "🎟️"')).toEqual({ name: "Jordan Lee", note: "🎟️", party: "Jordan Lee" });
    // Quotes inside the note stay in it.
    expect(venmo('Alex Chen "the "big" dinner"')).toEqual({ name: "Alex Chen", note: 'the "big" dinner', party: "Alex Chen" });
  });

  test("N1 Venmo with no note, an empty note, or no name before the quote: the name as it is", () => {
    expect(venmo("Alex Chen")).toEqual({ name: "Alex Chen", note: null, party: "Alex Chen" });
    expect(venmo('Alex Chen ""')).toEqual({ name: "Alex Chen", note: null, party: "Alex Chen" });
    expect(venmo('"just a note"')).toEqual({ name: '"just a note"', note: null, party: '"just a note"' });
    expect(venmo('Alex Chen "unclosed')).toEqual({ name: 'Alex Chen "unclosed', note: null, party: 'Alex Chen "unclosed' });
  });

  test("N1 random Venmo names and notes: the name comes back as a person writes it, the note exactly", async () => {
    const text = fc.string({ unit: fc.constantFrom("a", "B", " ", "é", "🍕", "🎟️", '"', "'", "-") });
    const name = text.map((s) => s.trim()).filter((s) => s.length > 0 && !s.includes(' "') && !s.startsWith('"'));
    const note = text.map((s) => s.trim()).filter((s) => s.length > 0);
    await fc.assert(
      fc.property(name, note, (n, t) => {
        expect(venmo(`${n} "${t}"`)).toEqual({ name: personCased(n), note: t, party: personCased(n) });
        // Without a note, it may be a purchase: its words exactly as sent.
        expect(venmo(n)).toMatchObject({ name: n, note: null });
      }),
    );
  });

  test("N1 Venmo's own rows (a transfer, a fee) name no one", () => {
    expect(venmo("Standard transfer to Chase")).toEqual({ name: "Standard transfer to Chase", note: null, party: null });
    expect(venmo("Instant transfer fee")).toMatchObject({ party: null });
  });

  test("N1 X3 a bank's Zelle row keeps its name, and says who it's with (and that it's Zelle); other bank rows name no one, quotes and all", () => {
    expect(readRowName("Zelle from Alex Chen", "checking")).toEqual({ name: "Zelle from Alex Chen", note: null, party: "Alex Chen", via: "Zelle" });
    expect(readRowName("Zelle payment from ALEX CHEN WFCT0Q2K3ZX9", "checking")).toMatchObject({ name: "Zelle payment from ALEX CHEN WFCT0Q2K3ZX9", party: "Alex Chen" });
    expect(readRowName("Zelle payment to Sam Park Conf# 7ab3c", "checking")).toMatchObject({ party: "Sam Park" });
    expect(readRowName("Zelle to Jordan Lee", "checking")).toMatchObject({ party: "Jordan Lee" });
    expect(readRowName('JOE "THE ART OF" COFFEE', "credit")).toEqual({ name: 'JOE "THE ART OF" COFFEE', note: null, party: null });
    expect(readRowName("Mobile deposit", "checking")).toMatchObject({ party: null });
  });
});

describe("X11 one function reads a row's name: a person's name as a person writes it, a merchant's exactly as sent", () => {
  test("a merchant's capitals are its name: AMC stays AMC, CVS stays CVS, MTA*NYCT PAYGO stays as the bank sent it", () => {
    expect(readRowName("AMC", "credit")).toEqual({ name: "AMC", note: null, party: null });
    expect(readRowName("CVS", "credit").name).toBe("CVS");
    expect(readRowName("MTA*NYCT PAYGO", "credit").name).toBe("MTA*NYCT PAYGO");
    expect(readRowName("TOYOTA FINANCIAL", "checking").name).toBe("TOYOTA FINANCIAL");
    // Plaid's merchant name (stored as the row's merchant when it sends one) is read exactly as it's cased.
    expect(readRowName("AMC Theatres", "credit").name).toBe("AMC Theatres");
    // On a Venmo account too (Venmo's card, paying a shop with Venmo): a merchant is never re-cased.
    expect(readRowName("CVS", "venmo")).toMatchObject({ name: "CVS", party: "CVS" });
    expect(readRowName("AMC", "venmo").name).toBe("AMC");
  });

  test("a Zelle or Venmo sender the bank shouts reads as a person writes it, in the card's title and in Add alike", () => {
    // The bank row keeps the bank's words; the person read out of them is title-cased.
    expect(readRowName("Zelle from SAM P PARK", "checking")).toEqual({ name: "Zelle from SAM P PARK", note: null, party: "Sam P Park", via: "Zelle" });
    // A Venmo row reads as its person.
    expect(readRowName('SAM P PARK "rent"', "venmo")).toMatchObject({ name: "Sam P Park", party: "Sam P Park", note: "rent" });
    // Venmo's own words name no one and stay as sent.
    expect(readRowName("STANDARD TRANSFER", "venmo")).toEqual({ name: "STANDARD TRANSFER", note: null, party: null });
    // A name with its own lowercase keeps its capitals.
    expect(readRowName("Zelle from DeShawn McKenzie", "checking").party).toBe("DeShawn McKenzie");
  });
});
