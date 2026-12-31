import type { Metadata } from "next";

import { RowDetail } from "@/components/activity/row-detail";
import { Screen } from "@/components/app-shell/screen";

export const metadata: Metadata = { title: "Row · Tab" };

export default async function RowPage({ params }: { params: Promise<{ rowId: string }> }) {
  const { rowId } = await params;
  const id = decodeURIComponent(rowId);
  return (
    <Screen screen={{ screen: "row", rowId: id }}>
      <RowDetail rowId={id} />
    </Screen>
  );
}
