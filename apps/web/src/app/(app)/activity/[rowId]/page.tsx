import type { Metadata } from "next";

import { RowDetail } from "@/components/activity/row-detail";

export const metadata: Metadata = { title: "Row · Tab" };

export default async function RowPage({ params }: { params: Promise<{ rowId: string }> }) {
  const { rowId } = await params;
  return <RowDetail rowId={decodeURIComponent(rowId)} />;
}
