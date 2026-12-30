import { readFileSync } from "node:fs";

import { beforeEach, describe, expect, test, vi } from "vitest";

// The sync itself is tested in lib/server/plaid; here only the door is.
const syncAll = vi.fn(async (): Promise<Record<string, unknown>> => ({ logins: 0, ok: 0, failed: 0 }));
vi.mock("@/lib/server/plaid/items", () => ({ syncAll }));
vi.mock("@/lib/server/plaid/deps", () => ({ plaidDeps: () => ({}) }));

const { GET, POST, maxDuration } = await import("./route");
const vercel = JSON.parse(readFileSync(new URL("../../../../../vercel.json", import.meta.url), "utf8")) as { fluid?: boolean; crons?: { path: string; schedule: string }[] };
const SECRET = process.env.CRON_SECRET ?? ""; // the fake one in vitest.config.ts

const call = (handler: typeof GET, authorization?: string) =>
  handler(new Request("http://localhost:3000/api/plaid/daily-sync", { headers: authorization === undefined ? {} : { authorization } }));

describe("the daily sync's door (Vercel Cron)", () => {
  beforeEach(() => syncAll.mockClear());

  test("K2 Vercel Cron's own call, GET with Authorization: Bearer CRON_SECRET, runs the sync", async () => {
    expect(SECRET.length).toBeGreaterThan(0);
    const res = await call(GET, `Bearer ${SECRET}`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ logins: 0, ok: 0, failed: 0 });
    expect(syncAll).toHaveBeenCalledOnce();
  });

  test("E13 a run where a login failed answers 500 with what each did, so the cron log never shows a quiet failure", async () => {
    const run = { logins: 2, ok: 1, failed: 1, runs: [{ item: "a", status: "failed", code: "TIMEOUT" }, { item: "b", status: "ok", added: 3 }] };
    syncAll.mockResolvedValueOnce(run);
    const res = await call(GET, `Bearer ${SECRET}`);
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual(run);
  });

  test("K2 vercel.json schedules exactly this route, once a day", () => {
    expect(vercel.crons).toEqual([{ path: "/api/plaid/daily-sync", schedule: "0 11 * * *" }]);
  });

  test("K2 another scheduler may POST the same", async () => {
    expect(POST).toBe(GET);
    expect((await call(POST, `Bearer ${SECRET}`)).status).toBe(200);
  });

  test("K2 anything but exactly `Bearer <secret>` is refused and syncs nothing", async () => {
    for (const header of [undefined, "", SECRET, `bearer ${SECRET}`, `Bearer  ${SECRET}`, `Basic ${SECRET}`, `Bearer ${SECRET.slice(0, -1)}`, `Bearer ${SECRET}x`, "Bearer "]) {
      const res = await call(GET, header);
      expect(res.status, JSON.stringify(header)).toBe(401);
      expect(await res.json()).toEqual({ error: "Not allowed" });
    }
    expect(syncAll).not.toHaveBeenCalled();
  });

  test("K2 without CRON_SECRET set, even `Bearer ` with nothing after it is refused", async () => {
    vi.stubEnv("CRON_SECRET", "");
    try {
      for (const header of ["Bearer ", "Bearer undefined", "Bearer"]) expect((await call(GET, header)).status).toBe(401);
    } finally {
      vi.unstubAllEnvs();
    }
    expect(syncAll).not.toHaveBeenCalled();
  });

  test("K2 it may run as long as Hobby allows with Fluid compute (300 seconds), which vercel.json turns on", () => {
    expect(maxDuration).toBe(300);
    expect(vercel.fluid).toBe(true);
  });
});
