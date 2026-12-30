import { describe, expect, test } from "vitest";
import { driverUrl } from "./client";
import { deployMigration } from "./deploy";

// Fake connection strings only.
const POOLED = "postgresql://owner:fake@ep-fake-pooler.example.neon.tech/neondb?sslmode=require";
const DIRECT = "postgresql://owner:fake@ep-fake.example.neon.tech/neondb?sslmode=require";

describe("deployMigration: the build's migration step", () => {
  test("K1 production migrates through Neon's direct URL when there is one", () => {
    expect(deployMigration({ VERCEL_ENV: "production", DATABASE_URL: POOLED, DATABASE_URL_UNPOOLED: DIRECT })).toEqual({ run: true, url: DIRECT, from: "DATABASE_URL_UNPOOLED" });
  });

  test("K1 production with only DATABASE_URL migrates through it", () => {
    expect(deployMigration({ VERCEL_ENV: "production", DATABASE_URL: DIRECT })).toEqual({ run: true, url: DIRECT, from: "DATABASE_URL" });
  });

  test("K1 an empty DATABASE_URL_UNPOOLED counts as none", () => {
    expect(deployMigration({ VERCEL_ENV: "production", DATABASE_URL: POOLED, DATABASE_URL_UNPOOLED: "" })).toMatchObject({ from: "DATABASE_URL" });
  });

  test("K1 production without a database fails the build rather than ship code ahead of its tables", () => {
    expect(() => deployMigration({ VERCEL_ENV: "production" })).toThrow(/set DATABASE_URL/);
    expect(() => deployMigration({ VERCEL_ENV: "production", DATABASE_URL: "", DATABASE_URL_UNPOOLED: "" })).toThrow(/set DATABASE_URL/);
  });

  test("K1 a preview or development build never migrates, even with the production database's URL", () => {
    for (const target of ["preview", "development"]) {
      const plan = deployMigration({ VERCEL_ENV: target, DATABASE_URL: POOLED, DATABASE_URL_UNPOOLED: DIRECT });
      expect(plan).toEqual({ run: false, why: `a Vercel ${target} build doesn't migrate; only production does` });
    }
  });

  test("K1 on Vercel without VERCEL_ENV it refuses, rather than risk a preview migrating production", () => {
    expect(() => deployMigration({ VERCEL: "1", DATABASE_URL: POOLED, DATABASE_URL_UNPOOLED: DIRECT })).toThrow(/VERCEL_ENV is missing/);
  });

  test("K1 off Vercel it migrates, like db:migrate", () => {
    expect(deployMigration({ DATABASE_URL: DIRECT })).toEqual({ run: true, url: DIRECT, from: "DATABASE_URL" });
  });
});

describe("driverUrl", () => {
  test("K5 drops Neon's channel_binding, which Postgres would refuse from postgres.js, and keeps the rest", () => {
    const url = new URL(driverUrl(`${POOLED}&channel_binding=require`));
    expect(url.searchParams.has("channel_binding")).toBe(false);
    expect(url.searchParams.get("sslmode")).toBe("require");
    expect(url.host).toBe("ep-fake-pooler.example.neon.tech");
    expect(url.password).toBe("fake");
  });

  test("K5 leaves any other URL exactly as it was", () => {
    expect(driverUrl(DIRECT)).toBe(DIRECT);
    expect(driverUrl("postgres://tab:tab@localhost:5432/tab_test")).toBe("postgres://tab:tab@localhost:5432/tab_test");
  });
});
