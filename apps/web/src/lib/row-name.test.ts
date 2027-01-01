import * as fc from "fast-check";
import { describe, expect, test } from "vitest";

import { displayName, readRowName } from "./row-name";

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
        expect(venmo(`${n} "${t}"`)).toEqual({ name: displayName(n), note: t, party: displayName(n) });
        expect(venmo(n)).toMatchObject({ name: displayName(n), note: null });
      }),
    );
  });

  test("N1 Venmo's own rows (a transfer, a fee) name no one", () => {
    expect(venmo("Standard transfer to Chase")).toEqual({ name: "Standard transfer to Chase", note: null, party: null });
    expect(venmo("Instant transfer fee")).toMatchObject({ party: null });
  });

  test("N1 X3 a bank's Zelle row keeps its name, and says who it's with (and that it's Zelle); other bank rows name no one, quotes and all", () => {
    expect(readRowName("Zelle from Alex Chen", "checking")).toEqual({ name: "Zelle from Alex Chen", note: null, party: "Alex Chen", via: "Zelle" });
    expect(readRowName("Zelle payment from ALEX CHEN WFCT0Q2K3ZX9", "checking")).toMatchObject({ party: "Alex Chen" });
    expect(readRowName("Zelle payment to Sam Park Conf# 7ab3c", "checking")).toMatchObject({ party: "Sam Park" });
    expect(readRowName("Zelle to Jordan Lee", "checking")).toMatchObject({ party: "Jordan Lee" });
    expect(readRowName('JOE "THE ART OF" COFFEE', "credit")).toEqual({ name: 'Joe "The Art Of" Coffee', note: null, party: null });
    expect(readRowName("Mobile deposit", "checking")).toMatchObject({ party: null });
  });
});

describe("X11 one name, one spelling: a row's name and who it's with are read as a person writes them, once, where the row is read", () => {
  test("a shouted bank name and its Zelle sender read the same on every screen (MTA*NYCT PAYGO is Mta*Nyct Paygo everywhere)", () => {
    expect(readRowName("MTA*NYCT PAYGO", "credit").name).toBe("Mta*Nyct Paygo");
    // The money-in card's title and its "Add … as a new person" both read the sender from here: one spelling.
    expect(readRowName("Zelle from SAM P PARK", "checking")).toEqual({ name: "Zelle from SAM P PARK", note: null, party: "Sam P Park", via: "Zelle" });
    expect(readRowName('SAM P PARK "rent"', "venmo")).toMatchObject({ name: "Sam P Park", party: "Sam P Park", note: "rent" });
    // A name with its own lowercase keeps its capitals.
    expect(readRowName("IKEA Brooklyn", "credit").name).toBe("IKEA Brooklyn");
  });
});
