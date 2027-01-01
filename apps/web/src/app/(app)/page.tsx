import { todayIn } from "@/lib/dates";
import { calendarNow } from "@/lib/server/clock";
import type { Metadata } from "next";

import { Screen } from "@/components/app-shell/screen";
import { HomeScreen } from "@/components/home/home-screen";
import { periodFrom } from "@/lib/tab/period";

export const metadata: Metadata = { title: "Home · Tab" };

export default async function HomePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(await searchParams)) if (typeof value === "string") params.set(key, value);
  // "This month" is New York's today, read once here so the page and the browser agree on it.
  const today = todayIn(calendarNow());
  const period = periodFrom(params, today);
  return (
    <Screen screen={{ screen: "home", period }}>
      <HomeScreen period={period} today={today} />
    </Screen>
  );
}
