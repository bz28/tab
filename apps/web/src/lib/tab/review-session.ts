"use client";

/**
 * What one sitting of To review remembers, in this tab only (sessionStorage: a reload keeps it, a new tab or
 * closing this one starts fresh). Nothing here is saved anywhere or counts for anything:
 *
 *   skipped  the cards you skipped, so they go after the rest (`skippedLast`) instead of coming back on top
 *   faces    the order the faces were in when you started, so they (and their number keys) stay put from card
 *            to card even after a Save changes who you split with most (`sessionFaces`)
 */
import { useSyncExternalStore } from "react";

export const SESSION_KEY = "tab.review-session";

interface Session {
  skipped: string[];
  faces: string[] | null;
}

const EMPTY: Session = { skipped: [], faces: null };
const listeners = new Set<() => void>();
let cached: { raw: string | null; value: Session } = { raw: null, value: EMPTY };

function read(): Session {
  let raw: string | null = null;
  try {
    raw = window.sessionStorage.getItem(SESSION_KEY);
  } catch {
    return cached.value; // storage off (private mode): this page's memory only
  }
  if (raw === cached.raw) return cached.value;
  let value = EMPTY;
  try {
    const parsed = raw ? (JSON.parse(raw) as Partial<Session>) : null;
    value = {
      skipped: Array.isArray(parsed?.skipped) ? parsed.skipped.filter((x): x is string => typeof x === "string") : [],
      faces: Array.isArray(parsed?.faces) ? parsed.faces.filter((x): x is string => typeof x === "string") : null,
    };
  } catch {
    value = EMPTY;
  }
  cached = { raw, value };
  return value;
}

function write(next: Session) {
  const raw = JSON.stringify(next);
  cached = { raw, value: next };
  try {
    window.sessionStorage.setItem(SESSION_KEY, raw);
  } catch {
    // storage off: kept in memory for this page
  }
  for (const listener of listeners) listener();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** This sitting's skipped cards and frozen face order, with ways to change them. Empty while rendered on the server. */
export function useReviewSession() {
  const session = useSyncExternalStore(subscribe, read, () => EMPTY);
  return {
    skipped: session.skipped,
    faces: session.faces,
    skip: (rowId: string) => {
      const now = read();
      // Skipped again: it goes to the very end again.
      write({ ...now, skipped: [...now.skipped.filter((id) => id !== rowId), rowId] });
    },
    /** Answered (or opened on purpose): it isn't skipped any more. */
    unskip: (rowId: string) => {
      const now = read();
      if (now.skipped.includes(rowId)) write({ ...now, skipped: now.skipped.filter((id) => id !== rowId) });
    },
    /** The first order seen is the sitting's; later calls only add people who weren't in it. */
    keepFaces: (order: readonly string[]) => {
      const now = read();
      const next = sessionFaces(now.faces, order);
      if (!now.faces || next.length !== now.faces.length) write({ ...now, faces: next });
    },
  };
}

/**
 * The faces' order for this sitting: as it was first (`frozen`), with anyone it didn't have (someone added since)
 * after, in today's order; people who are gone drop out. Pure.
 */
export function sessionFaces(frozen: readonly string[] | null, order: readonly string[]): string[] {
  if (!frozen) return [...order];
  const now = new Set(order);
  const kept = frozen.filter((id) => now.has(id));
  const had = new Set(kept);
  return [...kept, ...order.filter((id) => !had.has(id))];
}
