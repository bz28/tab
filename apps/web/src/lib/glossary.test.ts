import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { glossary } from "./glossary";

// The word list in docs/how_it_works.md, as `| **Term** (aside) | Meaning |` rows.
function docWordList() {
  const doc = readFileSync(new URL("../../../../docs/how_it_works.md", import.meta.url), "utf8");
  const section = doc.split("## Words\n")[1]?.split("\n### ")[0] ?? "";
  return section
    .split("\n")
    .filter((line) => line.startsWith("| **"))
    .map((line) => {
      const [, left = "", meaning] = line.split("|").map((cell) => cell.trim());
      const [, term, aside] = left.match(/^\*\*(.+?)\*\*(?: \((.+)\))?$/) ?? [];
      return { term, aside, meaning };
    });
}

test("J8 every ⓘ meaning matches the word list in docs/how_it_works.md, word for word", () => {
  const fromDoc = docWordList();
  expect(fromDoc.length).toBeGreaterThan(10);
  const fromApp = Object.values(glossary).map((entry) => ({
    term: entry.term,
    aside: "aside" in entry ? entry.aside : undefined,
    meaning: entry.meaning,
  }));
  expect(fromApp).toEqual(fromDoc);
});
