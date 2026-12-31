"use client";

import { useCallback, useEffect, useLayoutEffect, useRef } from "react";
import { flushSync } from "react-dom";

/**
 * `fn` as of every tap and key so far. Before it runs, React renders any update a click or a key made that it hasn't
 * rendered yet (React renders those a moment after the event, so a second event in the same moment would otherwise
 * read the render before), and then the newest render's `fn` runs.
 *
 * What it promises is only that: it flushes updates made by clicks and keys (React's sync updates), not ones made in a
 * passive effect. So anything a card's answer depends on must reach state in the event itself or in a layout effect
 * (as "what did they pay you back for" reports its answer), never through `useEffect`.
 *
 * A key or a click that answers a card uses it: Enter or the main button right after a tick answers with that tick.
 */
export function useNow<A extends unknown[]>(fn: (...args: A) => void): (...args: A) => void {
  const latest = useRef(fn);
  useLayoutEffect(() => {
    latest.current = fn;
  });
  return useCallback((...args: A) => {
    flushSync(() => undefined);
    latest.current(...args);
  }, []);
}

/** The page's keys, heard once for the life of the component, each handled by its newest render as of every change so far (`useNow`). */
export function useKeys(onKey: (event: KeyboardEvent) => void, options?: { capture?: boolean }): void {
  const now = useNow(onKey);
  const capture = options?.capture ?? false;
  useEffect(() => {
    document.addEventListener("keydown", now, { capture });
    return () => document.removeEventListener("keydown", now, { capture });
  }, [now, capture]);
}
