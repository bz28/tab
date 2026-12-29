import type { Metadata } from "next";
import { Suspense } from "react";

import { RowDetail } from "@/components/activity/row-detail";
import { LoadingState } from "@/components/states";

export const metadata: Metadata = { title: "Row · Tab" };

export default async function RowPage({ params }: { params: Promise<{ rowId: string }> }) {
  const { rowId } = await params;
  return (
    <Suspense fallback={<LoadingState rows={3} label="Loading row" />}>
      <RowDetail rowId={decodeURIComponent(rowId)} />
    </Suspense>
  );
}
