import type { Metadata } from "next";

import { Screen } from "@/components/app-shell/screen";
import { ReviewScreen } from "@/components/review/review-screen";

export const metadata: Metadata = { title: "To review · Tab" };

/** To review, one card at a time (Home's Start, or R on a laptop). Reads the layout's data; saves through the write path's actions. */
export default async function ReviewPage({ searchParams }: { searchParams: Promise<{ row?: string | string[] }> }) {
  const { row } = await searchParams;
  return (
    <Screen screen={{ screen: "review", row: typeof row === "string" && row ? row : null }}>
      <ReviewScreen />
    </Screen>
  );
}
