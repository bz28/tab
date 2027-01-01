import { fileURLToPath } from "node:url";
import { ESLint } from "eslint";
import { describe, expect, test } from "vitest";

// A promise nobody awaits fails nothing: an un-awaited fc.assert passed whatever its cases found.
// The web app's own lint (the root config's floatingPromises) refuses one, in tests and source alike.
const eslint = new ESLint({ cwd: fileURLToPath(new URL("../..", import.meta.url)) });

// Linted as if it were a real file of the app: the lint is type-aware, so the file it names must be one the
// app's tsconfig holds (its text is replaced, never read).
async function ruleIds(code: string, filePath: string): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath });
  return (result?.messages ?? []).map((m) => m.ruleId ?? "parse-error");
}

describe("Z1 every promise is awaited or handled", () => {
  test.each([
    ["in a test", "src/lib/money.test.ts"],
    ["in the app", "src/lib/money.ts"],
  ])("Z1 an un-awaited fc.assert is a lint error %s", async (_where, filePath) => {
    const code = 'import * as fc from "fast-check";\nexport function f() { fc.assert(fc.property(fc.nat(), (n) => n >= 0)); }\n';
    expect(await ruleIds(code, filePath)).toContain("@typescript-eslint/no-floating-promises");
  });
});
