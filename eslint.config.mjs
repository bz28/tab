// Lint for the plain TypeScript packages (packages/*). apps/web has its own
// config (Next.js rules). A package can add rules in its own eslint.config.mjs.
import js from "@eslint/js";
import tseslint from "typescript-eslint";

export const unusedVars = {
  "@typescript-eslint/no-unused-vars": [
    "error",
    {
      argsIgnorePattern: "^_",
      varsIgnorePattern: "^_",
      caughtErrorsIgnorePattern: "^_",
      destructuredArrayIgnorePattern: "^_",
    },
  ],
};

// A promise nobody awaits can fail without failing anything: fast-check 5's fc.assert
// returns one, so an un-awaited property test passed whatever it found. Type-aware, so
// each file is read with its nearest tsconfig.json (a package whose tests may use what its
// source may not keeps a tsconfig.json in its test folder).
export const floatingPromises = {
  files: ["**/*.{ts,tsx,mts,cts}"],
  languageOptions: { parserOptions: { projectService: true } },
  rules: {
    "@typescript-eslint/no-floating-promises": "error",
    "@typescript-eslint/no-misused-promises": "error",
    "@typescript-eslint/await-thenable": "error",
  },
};

export default tseslint.config(
  { ignores: ["**/dist/**", "**/node_modules/**", "**/.next/**", "**/drizzle/**"] },
  js.configs.recommended,
  ...tseslint.configs.strict,
  { rules: unusedVars },
  floatingPromises,
);
