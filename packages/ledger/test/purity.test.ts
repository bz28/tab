import { fileURLToPath } from "node:url";
import { ESLint } from "eslint";
import { describe, expect, test } from "vitest";

// The ledger's lint config is what keeps it pure (no clock, randomness, I/O
// or floats). If someone loosens it, these fail.
const eslint = new ESLint({ cwd: fileURLToPath(new URL("..", import.meta.url)) });

// Linted as if it were a real file of the ledger: the lint is type-aware, so the file it
// names must be one the ledger's tsconfig holds (its text is replaced, never read).
async function ruleIds(code: string): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath: "src/index.ts" });
  return (result?.messages ?? []).map((m) => m.ruleId ?? "parse-error");
}

describe("ledger purity lint", () => {
  test.each([
    ["the clock", "export const now = Date.now();", "no-restricted-globals"],
    ["randomness", "export const r = Math.random();", "no-restricted-properties"],
    ["float parsing", 'export const f = parseFloat("1.5");', "no-restricted-globals"],
    ["file I/O", 'export { readFileSync } from "node:fs";', "no-restricted-imports"],
    ["the clock through globalThis", "export const now = globalThis.Date.now();", "no-restricted-globals"],
    ["randomness through globalThis", "export const r = globalThis.Math.random();", "no-restricted-globals"],
    ["float parsing through globalThis", 'export const f = globalThis.parseFloat("1.5");', "no-restricted-globals"],
    ["an alias of globalThis", "const g = globalThis; export const now = g.Date.now();", "no-restricted-globals"],
    ["code built from a string", 'export const f = new Function("return Date.now()");', "no-new-func"],
    ["eval", 'export const f = eval("1");', "no-eval"],
    ["Number() on a string", 'export const n = Number("1.5");', "no-restricted-syntax"],
    ["unary plus on a string", 'export const n = +"1.5";', "no-restricted-syntax"],
    ["the ambient time zone", "export const tz = new Intl.DateTimeFormat();", "no-restricted-globals"],
  ])("rejects %s", async (_what, code, rule) => {
    expect(await ruleIds(code)).toContain(rule);
  });

  test("accepts plain integer math", async () => {
    expect(await ruleIds("export const total = (a: number, b: number) => a + b;")).toEqual([]);
    expect(await ruleIds("export const ok = (a: number) => Number.isSafeInteger(a) && Math.trunc(a) === a;")).toEqual([]);
  });
});
