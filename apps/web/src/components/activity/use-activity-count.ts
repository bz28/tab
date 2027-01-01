"use client";

import { useEffect, useState } from "react";

import { countOf } from "@/lib/counts";
import * as actions from "@/lib/server/labels/actions";
import { filtersToQuery, type Filters } from "@/lib/tab/views";

/** How long the sheets wait for you to stop changing filters before they ask how many rows match, in ms. */
const SETTLE = 120;

/**
 * How many rows Activity would list for these filters, counted on the server over your whole history (the Filters
 * and Dates sheets' "Show N payments"): null until the count for these filters is here.
 */
export function useActivityCount(filters: Filters): number | null {
  const query = filtersToQuery(filters);
  const [counted, setCounted] = useState<{ query: string; count: number } | null>(null);
  useEffect(() => {
    let live = true;
    const wait = window.setTimeout(() => {
      actions.activityCount(query).then(
        (count) => live && setCounted({ query, count }),
        () => undefined,
      );
    }, SETTLE);
    return () => {
      live = false;
      window.clearTimeout(wait);
    };
  }, [query]);
  return counted?.query === query ? counted.count : null;
}

/** The sheets' button: "Show 12 payments", or "Show payments" while the count is on its way. */
export const showWords = (count: number | null) => (count === null ? "Show payments" : `Show ${countOf(count, "payment")}`);
