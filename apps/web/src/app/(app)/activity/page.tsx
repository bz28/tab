import type { Metadata } from "next";
import { Suspense } from "react";

import { ActivityScreen } from "@/components/activity/activity-screen";
import { LoadingState } from "@/components/states";

export const metadata: Metadata = { title: "Activity · Tab" };

export default function ActivityPage() {
  // The filters live in the address bar, which is read in the browser.
  return (
    <Suspense fallback={<LoadingState rows={6} label="Loading rows" />}>
      <ActivityScreen />
    </Suspense>
  );
}
