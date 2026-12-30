import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";

const vercel = JSON.parse(readFileSync(new URL("../vercel.json", import.meta.url), "utf8")) as { ignoreCommand: string };

/** Runs vercel.json's ignoreCommand as Vercel does (a shell; exit 0 = skip the build). */
function skips(env: Record<string, string>): boolean {
  try {
    execFileSync("sh", ["-c", vercel.ignoreCommand], { env: { NODE_ENV: "production", PATH: process.env.PATH ?? "", ...env }, stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

describe("K1 only production deploys", () => {
  test("K1 a production build goes ahead", () => {
    expect(skips({ VERCEL: "1", VERCEL_ENV: "production" })).toBe(false);
  });

  test("K1 a preview or development build is skipped, so no branch runs against the production database", () => {
    expect(skips({ VERCEL: "1", VERCEL_ENV: "preview" })).toBe(true);
    expect(skips({ VERCEL: "1", VERCEL_ENV: "development" })).toBe(true);
  });

  test("K1 a build that can't say what it is is skipped too", () => {
    expect(skips({ VERCEL: "1" })).toBe(true);
    expect(skips({ VERCEL: "1", VERCEL_ENV: "" })).toBe(true);
    expect(skips({ VERCEL: "1", VERCEL_ENV: "Production" })).toBe(true);
  });
});
