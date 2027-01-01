import type { Metadata } from "next";

import { Screen } from "@/components/app-shell/screen";
import { InsightsScreen } from "@/components/insights/insights-screen";
import { todayIn } from "@/lib/dates";
import { calendarNow } from "@/lib/server/clock";
import { insightsFrom } from "@/lib/tab/insights";

export const metadata: Metadata = { title: "Insights · Tab" };

export default async function InsightsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(await searchParams)) if (typeof value === "string") params.set(key, value);
  // "This month" is New York's today, read once here so the page and the browser agree on it.
  const today = todayIn(calendarNow());
  const { period, category } = insightsFrom(params, today);
  return (
    <Screen screen={{ screen: "insights", period, category }}>
      <InsightsScreen period={period} today={today} />
    </Screen>
  );
}
