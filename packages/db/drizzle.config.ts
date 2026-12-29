import { defineConfig } from "drizzle-kit";

// Migrations are generated from src/schema.ts into ./drizzle and committed.
export default defineConfig({
  dialect: "postgresql",
  schema: "./src/schema.ts",
  out: "./drizzle",
  dbCredentials: {
    url: process.env.DATABASE_URL ?? "",
  },
  strict: true,
  verbose: true,
});
