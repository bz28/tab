import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { PageHeader } from "@/components/page-header";
import { backHref, RowSummary } from "@/components/sheets/parts";
import { SplitSheet } from "@/components/sheets/split-sheet";
import { splitScreen } from "@/lib/server/labels/sheets";

export const metadata: Metadata = { title: "Split · Tab" };

export default async function SplitPage({ params, searchParams }: { params: Promise<{ rowId: string }>; searchParams: Promise<{ back?: string | string[] }> }) {
  const { rowId } = await params;
  const screen = await splitScreen(rowId);
  if (!screen) notFound();
  const back = backHref((await searchParams).back, "/activity");
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Split" back={{ href: back, label: "Back" }} />
      <RowSummary row={screen.sheet.row} />
      <SplitSheet sheet={screen.sheet} people={screen.people} />
    </div>
  );
}
