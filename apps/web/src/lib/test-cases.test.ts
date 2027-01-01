import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";

/** Tests are named by case ID (CLAUDE.md), so every ID in docs/test_cases.md names one case only. */
test("every case ID in docs/test_cases.md is used once", () => {
  const doc = readFileSync(fileURLToPath(new URL("../../../../docs/test_cases.md", import.meta.url)), "utf8");
  const ids = [...doc.matchAll(/^\| ([A-Z]+[0-9]+) \|/gm)].map((m) => m[1]);
  expect(ids.length).toBeGreaterThan(100);
  expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([]);
});
