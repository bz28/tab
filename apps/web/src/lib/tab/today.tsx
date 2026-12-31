"use client";

import type { LocalDate } from "@tab/ledger";
import { createContext, useContext } from "react";

const TodayContext = createContext<LocalDate | null>(null);

/**
 * Today in New York, read once on the server (`todayIn`, in the app's layout) and handed to every screen, so
 * the page the server draws and the browser's agree on what "this year" and "this week" are.
 */
export function TodayProvider({ today, children }: { today: LocalDate; children: React.ReactNode }) {
  return <TodayContext.Provider value={today}>{children}</TodayContext.Provider>;
}

/** Today (`YYYY-MM-DD`, New York). Only inside the signed-in app (its layout provides it). */
export function useToday(): LocalDate {
  const today = useContext(TodayContext);
  if (!today) throw new Error("useToday: no TodayProvider (the app's layout gives one)");
  return today;
}

/** This year ("2026"): what every date's words leave out (`formatDay`). */
export const useThisYear = () => useToday().slice(0, 4);
