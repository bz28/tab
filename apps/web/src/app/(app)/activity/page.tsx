import type { Metadata } from "next";

import { ActivityScreen } from "@/components/activity/activity-screen";

export const metadata: Metadata = { title: "Activity · Tab" };

export default async function ActivityPage({ searchParams }: { searchParams: Promise<Record<string, string | string[]>> }) {
  // Rendered for each request, with its filters, so the list arrives filtered (no loading flash).
  await searchParams;
  return <ActivityScreen />;
}
