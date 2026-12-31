import type { Metadata } from "next";

import { ActivityScreen } from "@/components/activity/activity-screen";
import { Screen } from "@/components/app-shell/screen";
import { ACTIVITY_PAGE, activityQuery } from "@/lib/tab/views";

export const metadata: Metadata = { title: "Activity · Tab" };

export default async function ActivityPage({ searchParams }: { searchParams: Promise<Record<string, string | string[]>> }) {
  // Rendered for each request, with its filters, so the list arrives filtered (no loading flash): its first page only.
  const query = activityQuery(await searchParams);
  return (
    <Screen screen={{ screen: "activity", query, rows: ACTIVITY_PAGE, beside: null }}>
      <ActivityScreen />
    </Screen>
  );
}
