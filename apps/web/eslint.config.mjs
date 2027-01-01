// Adapted from Veradic's web lint config: Next.js core-web-vitals + TypeScript.
import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import { floatingPromises } from "../../eslint.config.mjs";

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  // Every promise is awaited or handled (the root config says why).
  floatingPromises,
  // Allow intentionally unused args/vars prefixed with an underscore.
  {
    rules: {
      "@typescript-eslint/no-unused-vars": [
        "error",
        {
          argsIgnorePattern: "^_",
          varsIgnorePattern: "^_",
          caughtErrorsIgnorePattern: "^_",
          destructuredArrayIgnorePattern: "^_",
        },
      ],
    },
  },
  // What the browser holds is a slice of your state (lib/labels/slice.ts), never your whole history: a sum over every
  // row worked out there would be wrong. These are worked out on the server (lib/server/screens) and sent as numbers.
  {
    files: ["src/components/**/*.{ts,tsx}", "src/lib/tab/**/*.{ts,tsx}"],
    ignores: ["**/*.test.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "@tab/ledger",
              importNames: ["totals", "owedToYou", "personCard", "withMoneyLeft", "suggestSplits", "refundedCharges", "spendGroups"],
              message: "A screen holds a slice of your state: add up every row on the server (lib/server/screens) and send the number.",
            },
            {
              name: "@/lib/labels/lists",
              importNames: ["purchasesFor", "chargeLines", "refundChoices"],
              message: "Every purchase or charge is read on the server (moneyIn, or the sheet's own read); lay drafts on with plannedPurchases / plannedCharges.",
            },
            {
              name: "@/lib/labels/sheets",
              importNames: ["peopleList", "moneyInRows", "moneyInFor", "personSheet"],
              message: "These read every row: the page works them out on the server (lib/server/labels/sheets.ts).",
            },
          ],
        },
      ],
    },
  },
  // Playwright's report and results are generated (and gitignored), not our code.
  globalIgnores([".next/**", "out/**", "build/**", "next-env.d.ts", "playwright-report/**", "test-results/**"]),
]);
