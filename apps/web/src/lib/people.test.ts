import { describe, expect, test } from "vitest";

import { nameTaken } from "./names";
import { findPeople, foldName, inSplitOrder } from "./people";

// Fake people only.
const people = [
  { id: "alex", name: "Alex Chen" },
  { id: "sam", name: "Sam Park" },
  { id: "jordan", name: "Jordan Lee" },
  { id: "chloe", name: "Chloé Martin" },
  { id: "rosa", name: "Rosa Samuels" },
  { id: "zoe", name: "ZOË  Brooks" },
];
const ids = (query: string) => findPeople(people, query).map((p) => p.id);

describe("S1 finding someone by name", () => {
  test("S1 case doesn't matter", () => {
    expect(ids("alex")).toEqual(["alex"]);
    expect(ids("ALEX CHEN")).toEqual(["alex"]);
    expect(ids("zoë brooks")).toEqual(["zoe"]);
  });

  test("S1 accents don't matter, typed or saved", () => {
    expect(ids("chloe")).toEqual(["chloe"]);
    expect(ids("Chloé")).toEqual(["chloe"]);
    expect(ids("zoe")).toEqual(["zoe"]);
  });

  test("S1 anywhere in the name: the middle of a first or last name", () => {
    expect(ids("artin")).toEqual(["chloe"]);
    expect(ids("hen")).toEqual(["alex"]);
    expect(ids("ee")).toEqual(["jordan"]);
  });

  test("S1 a word that starts with it comes before one that has it inside, otherwise in the order given", () => {
    // Sam Park and Rosa Samuels both start a word with "sam"; neither is "inside".
    expect(ids("sam")).toEqual(["sam", "rosa"]);
    // Zoë Brooks has an s inside, so she comes after the two whose word starts with it.
    expect(ids("s")).toEqual(["sam", "rosa", "zoe"]);
    // Both inside: in the order given (the people you split with most first).
    expect(ids("ar")).toEqual(["sam", "chloe"]);
    expect(findPeople([...people].reverse(), "ar").map((p) => p.id)).toEqual(["chloe", "sam"]);
  });

  test("S1 extra spaces are one space, and an empty search finds no one", () => {
    expect(ids("  zoe   brooks ")).toEqual(["zoe"]);
    expect(ids("")).toEqual([]);
    expect(ids("   ")).toEqual([]);
  });

  test("S1 no match: no one found, and the name is free to add as someone new", () => {
    expect(ids("Riley")).toEqual([]);
    expect(nameTaken("Riley", people.map((p) => p.name))).toBe(false);
  });

  test("S1 a name you already have (case aside) isn't offered as someone new, by the write path's own rule", () => {
    expect(nameTaken("alex chen", people.map((p) => p.name))).toBe(true);
    expect(nameTaken("  Sam Park ", people.map((p) => p.name))).toBe(true);
    // Only part of a name is a new name: "Alex" is someone else than Alex Chen.
    expect(nameTaken("Alex", people.map((p) => p.name))).toBe(false);
  });

  test("S1 foldName: case, accents and spaces aside", () => {
    expect(foldName("  CHLOÉ   Martin ")).toBe("chloe martin");
  });
});

test("S8 inSplitOrder: the suggestion's order first, then anyone it doesn't list, as given", () => {
  expect(inSplitOrder(people, ["jordan", "alex"]).map((p) => p.id)).toEqual(["jordan", "alex", "sam", "chloe", "rosa", "zoe"]);
  expect(inSplitOrder(people, []).map((p) => p.id)).toEqual(people.map((p) => p.id));
  // An id no one has (someone since removed) is skipped.
  expect(inSplitOrder(people, ["gone", "zoe"]).map((p) => p.id)).toEqual(["zoe", "alex", "sam", "jordan", "chloe", "rosa"]);
});
