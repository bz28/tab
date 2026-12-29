// The ledger is pure money math (CLAUDE.md, rule 3): no I/O, no clock, no
// randomness, so the same input always gives the same cents. Lint enforces it.
import base from "../../eslint.config.mjs";

const banned = "The ledger is pure: pass the value in from the caller instead.";

export default [
  ...base,
  {
    files: ["src/**/*.ts"],
    rules: {
      "no-restricted-globals": [
        "error",
        { name: "Date", message: `No clock in the ledger. ${banned}` },
        { name: "fetch", message: `No I/O in the ledger. ${banned}` },
        { name: "process", message: `No environment in the ledger. ${banned}` },
        { name: "parseFloat", message: "Money is integer cents; never parse floats." },
      ],
      "no-restricted-properties": [
        "error",
        { object: "Math", property: "random", message: `No randomness in the ledger. ${banned}` },
        { object: "Number", property: "parseFloat", message: "Money is integer cents; never parse floats." },
      ],
      "no-restricted-imports": [
        "error",
        { patterns: [{ group: ["node:*", "fs", "path", "http", "https", "crypto", "child_process"], message: `No I/O in the ledger. ${banned}` }] },
      ],
    },
  },
];
