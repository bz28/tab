// The ledger is pure money math (CLAUDE.md, rule 3): no I/O, no clock, no
// randomness, so the same input always gives the same cents. Lint enforces it.
import base from "../../eslint.config.mjs";

const banned = "The ledger is pure: pass the value in from the caller instead.";

export default [
  ...base,
  // The tests have their own tsconfig (they may use node; the ledger itself may not).
  {
    files: ["test/**/*.ts", "vitest.config.ts"],
    languageOptions: { parserOptions: { projectService: false, project: "./tsconfig.test.json", tsconfigRootDir: import.meta.dirname } },
  },
  {
    files: ["src/**/*.ts"],
    rules: {
      "no-restricted-globals": [
        "error",
        { name: "Date", message: `No clock in the ledger. ${banned}` },
        { name: "fetch", message: `No I/O in the ledger. ${banned}` },
        { name: "process", message: `No environment in the ledger. ${banned}` },
        { name: "parseFloat", message: "Money is integer cents; never parse floats." },
        { name: "Intl", message: "No time zones or locale formatting in the ledger; screens format money and dates." },
        // Every banned global is also reachable through these, so ban them outright.
        ...["globalThis", "window", "self", "global"].map((name) => ({
          name,
          message: `No reaching for globals in the ledger. ${banned}`,
        })),
      ],
      // Code built from strings would get past every rule here.
      "no-eval": "error",
      "no-implied-eval": "error",
      "no-new-func": "error",
      "no-restricted-properties": [
        "error",
        { object: "Math", property: "random", message: `No randomness in the ledger. ${banned}` },
        { object: "Number", property: "parseFloat", message: "Money is integer cents; never parse floats." },
      ],
      "no-restricted-syntax": [
        "error",
        {
          selector: "CallExpression[callee.name='Number'], NewExpression[callee.name='Number']",
          message: "Money is integer cents; don't convert strings with Number(). Parse at the edge and pass cents in.",
        },
        {
          selector: "UnaryExpression[operator='+']",
          message: "Unary + converts strings to floats; money is integer cents.",
        },
      ],
      "no-restricted-imports": [
        "error",
        { patterns: [{ group: ["node:*", "fs", "path", "http", "https", "crypto", "child_process"], message: `No I/O in the ledger. ${banned}` }] },
      ],
    },
  },
];
