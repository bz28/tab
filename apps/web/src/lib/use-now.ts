"use client";

import { useCallback, useEffect, useLayoutEffect, useRef } from "react";
import { flushSync } from "react-dom";

/**
 * `fn` as of every change so far. Before it runs, React finishes any update still on its way (a tick a moment ago,
 * which React renders a moment later, after the event that made it), and then the newest render's `fn` runs, so what
 * it reads (the card's answer, its ticks) is never a value from the render before.
 *
 * A key or a click that answers a card uses it: a keyboard can tick with Space and press Enter before the next frame,
 * and Enter must answer with that tick.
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
