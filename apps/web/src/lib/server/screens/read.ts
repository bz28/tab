import "server-only";

import { isLocalDate } from "@tab/ledger";
import { cache } from "react";

import { todayIn } from "@/lib/dates";
import { calendarNow } from "@/lib/server/clock";
import { ownerDb } from "@/lib/server/db";
import { readTab } from "@/lib/server/labels/read";
import { freshness } from "@/lib/server/plaid/status";
import { periodKinds, type Period } from "@/lib/tab/period";
import type { ScreenKey, TabView } from "@/lib/tab/screen";
import type { Place } from "@/lib/tab/views";

import { ACTIVITY_MOST } from "./activity";
import { screenOf } from "./screens";

/**
 * Your whole state, read once per request as you, with the stamp of what's changed read first (so a change landing
 * mid-read shows as a new stamp, L1): the layout and the page share it, so a screen costs one read, however many
 * parts of it read. Never sent as it is: each screen gets its own view of it (`screenOf`).
 */
export const readWhole = cache(async (userId: string) => {
  const now = new Date();
  const fresh = await freshness(ownerDb(), userId, now);
  // Today from the same moment the stamp was read at (in production exactly that moment; screen tests pin it).
  const calendar = calendarNow(process.env, () => now);
  const tab = await readTab(ownerDb(), userId, { now: calendar.toISOString() });
  return { now, fresh, tab, today: todayIn(calendar) };
});

/** What `key`'s screen shows, read as you. */
export async function readScreen(userId: string, key: ScreenKey): Promise<TabView> {
  const { tab, today } = await readWhole(userId);
  return screenOf(tab, key, today);
}

const text = (v: unknown, most = 200): v is string => typeof v === "string" && v.length <= most;
const id = (v: unknown): v is string => text(v, 64) && v.length > 0;

/** A screen key from the browser, checked for shape: anything else is no key at all. */
export function parseKey(input: unknown): ScreenKey | null {
  if (!input || typeof input !== "object") return null;
  const k = input as Record<string, unknown>;
  switch (k.screen) {
    case "shell":
    case "categories":
    case "rules":
      return { screen: k.screen };
    case "rule":
      return id(k.id) ? { screen: "rule", id: k.id } : null;
    case "home": {
      const p = k.period as Partial<Period> | undefined;
      const kind = periodKinds.find((x) => x.value === p?.kind)?.value;
      if (!kind || !text(p?.from, 10) || !text(p?.to, 10) || !isLocalDate(p.from) || !isLocalDate(p.to)) return null;
      return { screen: "home", period: { kind, from: p.from, to: p.to } };
    }
    case "insights": {
      const p = k.period as Partial<Period> | undefined;
      if ((p?.kind !== "month" && p?.kind !== "year") || !text(p.from, 10) || !text(p.to, 10) || !isLocalDate(p.from) || !isLocalDate(p.to)) return null;
      if (k.category !== null && !id(k.category)) return null;
      return { screen: "insights", period: { kind: p.kind, from: p.from, to: p.to }, category: k.category ?? null };
    }
    case "activity": {
      if (!text(k.query, 2_000) || typeof k.rows !== "number" || !Number.isInteger(k.rows) || k.rows < 1) return null;
      if (k.beside !== null && !id(k.beside)) return null;
      // A jump far down a long history asks for many rows: at most this many come in one read.
      return { screen: "activity", query: k.query, rows: Math.min(k.rows, ACTIVITY_MOST), beside: k.beside ?? null };
    }
    case "row":
      return id(k.rowId) ? { screen: "row", rowId: k.rowId } : null;
    case "review":
      if (k.row !== null && !id(k.row)) return null;
      return { screen: "review", row: k.row ?? null };
    default:
      return null;
  }
}

/** A place in Activity's list from the browser (where its next page starts), checked for shape. */
export function parsePlace(input: unknown): Place | null {
  if (!input || typeof input !== "object") return null;
  const p = input as { date?: unknown; row?: { id?: unknown; postedDate?: unknown; name?: unknown; amount?: unknown } };
  if (!text(p.date, 10) || !p.row || !id(p.row.id) || !text(p.row.postedDate, 10) || !text(p.row.name, 500)) return null;
  if (typeof p.row.amount !== "number" || !Number.isSafeInteger(p.row.amount)) return null;
  return { date: p.date, row: { id: p.row.id, postedDate: p.row.postedDate, name: p.row.name, amount: p.row.amount } };
}
