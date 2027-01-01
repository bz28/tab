import { expect, test } from "vitest";

import { linkedWords, owedBeforeTab, OWED_BEFORE_TAB, owedBeforeTabLabel, paidHow, paidHowWords, paidWay, sameMoneyWords, sentence } from "./words";

test("N13 Another way's How is read back from the words a payment keeps: Cash, Zelle (case and spaces aside), else Other in those words", () => {
  expect(paidWay("Cash")).toEqual({ way: "Cash", words: "" });
  expect(paidWay(" zelle ")).toEqual({ way: "Zelle", words: "" });
  expect(paidWay("Apple Cash")).toEqual({ way: "Other", words: "Apple Cash" });
  // Stored as the choice's name, or what you typed for Other; typing a choice's name is that choice.
  expect(paidHow("Cash", "ignored")).toBe("Cash");
  expect(paidHow("Zelle", "")).toBe("Zelle");
  expect(paidHow("Other", "  a check ")).toBe("a check");
  expect(paidHow("Other", "CASH")).toBe("Cash");
  // Every screen says it one way.
  expect(paidHowWords("Cash")).toBe("Paid in cash");
  expect(paidHowWords("Zelle")).toBe("Paid by Zelle");
  expect(paidHowWords("Apple Cash")).toBe("Paid by Apple Cash");
});

test("N14 one word list: what they owed before Tab, a link from someone's page, and the hidden side of a pair", () => {
  expect(OWED_BEFORE_TAB).toBe("what they owed before Tab");
  expect(owedBeforeTab("Sam Park")).toBe("what Sam Park owed before Tab");
  expect(sentence(OWED_BEFORE_TAB)).toBe("What they owed before Tab");
  // On its own (a list line, Home), named by first name: "What Alex owed before Tab".
  expect(owedBeforeTabLabel("Alex Chen")).toBe("What Alex owed before Tab");
  expect(linkedWords(8340, "Sam")).toBe("Linked $83.40 from Sam");
  expect(sameMoneyWords({ where: "Venmo", amount: -5630, counts: true })).toEqual({
    long: "Same money as Venmo −$56.30 · counted there",
    short: "counted in Venmo",
  });
  // Two transfers: neither side counts, so it never says "counted there".
  expect(sameMoneyWords({ where: "Chase Checking", amount: -150000, counts: false })).toEqual({
    long: "Same money as Chase Checking −$1,500.00 · both between your accounts",
    short: "same money",
  });
});
