import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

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
  // The other side a pending charge the bank dropped (the pair kept until it posts): it counts nowhere yet.
  expect(sameMoneyWords({ where: "Venmo", amount: -8200, counts: true, waiting: true })).toEqual({
    long: "Same money as Venmo −$82.00 · waiting for it to post",
    short: "waiting to post",
  });
  // Two transfers: neither side counts, so it never says "counted there".
  expect(sameMoneyWords({ where: "Chase Checking", amount: -150000, counts: false })).toEqual({
    long: "Same money as Chase Checking −$1,500.00 · both between your accounts",
    short: "same money",
  });
});

/** The phrase spelled out: "what they", or a name put in by a template literal or JSX, before "owed before Tab". */
const SPELLED = /[Ww]hat (they|\$?\{[^}]+\}) owed before Tab/;

test("N14 the words for a debt from before Tab are built in one place: no screen writes them itself", () => {
  // Every .ts/.tsx under src except the word list, the glossary and tests: code (not comments) that spells the phrase.
  const root = fileURLToPath(new URL("../../", import.meta.url));
  const files = (readdirSync(root, { recursive: true }) as string[]).filter(
    (f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f) && !/lib\/(labels\/words|glossary)\.ts$/.test(f),
  );
  const spelled = files.flatMap((f) =>
    readFileSync(join(root, f), "utf8")
      .split("\n")
      .map((line, i) => ({ at: `${f}:${i + 1}`, code: line.replace(/\/\*.*?\*\/|\/\/.*$|^\s*(\/\*\*|\*).*$/g, "") }))
      .filter(({ code }) => SPELLED.test(code)),
  );
  expect(spelled.map((s) => s.at)).toEqual([]);
  // The scan reaches every way a screen could spell it: words, a template literal's hole, a JSX expression.
  for (const written of ["what they owed before Tab", "What ${first} owed before Tab", "What {first} owed before Tab"]) expect(written).toMatch(SPELLED);
});
