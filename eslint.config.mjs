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

export default tseslint.config(
  { ignores: ["**/dist/**", "**/node_modules/**", "**/.next/**", "**/drizzle/**"] },
  js.configs.recommended,
  ...tseslint.configs.strict,
  { rules: unusedVars },
);
