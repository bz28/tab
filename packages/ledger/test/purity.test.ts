import { fileURLToPath } from "node:url";
import { ESLint } from "eslint";
import { describe, expect, test } from "vitest";

// The ledger's lint config is what keeps it pure (no clock, randomness, I/O
// or floats). If someone loosens it, these fail.
const eslint = new ESLint({ cwd: fileURLToPath(new URL("..", import.meta.url)) });

async function ruleIds(code: string): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath: "src/sample.ts" });
  return (result?.messages ?? []).map((m) => m.ruleId ?? "parse-error");
}

describe("ledger purity lint", () => {
  test.each([
    ["the clock", "export const now = Date.now();", "no-restricted-globals"],
    ["randomness", "export const r = Math.random();", "no-restricted-properties"],
    ["float parsing", 'export const f = parseFloat("1.5");', "no-restricted-globals"],
    ["file I/O", 'export { readFileSync } from "node:fs";', "no-restricted-imports"],
  ])("rejects %s", async (_what, code, rule) => {
    expect(await ruleIds(code)).toContain(rule);
  });

  test("accepts plain integer math", async () => {
    expect(await ruleIds("export const total = (a: number, b: number) => a + b;")).toEqual([]);
  });
});
