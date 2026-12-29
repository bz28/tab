import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { PageHeader } from "@/components/page-header";
import { backHref } from "@/lib/back";
import { yearIn } from "@/lib/dates";
import { RowSummary } from "@/components/sheets/parts";
import { SplitSheet } from "@/components/sheets/split-sheet";
import { splitScreen } from "@/lib/server/labels/sheets";

export const metadata: Metadata = { title: "Split · Tab" };

export default async function SplitPage({ params, searchParams }: { params: Promise<{ rowId: string }>; searchParams: Promise<{ back?: string | string[] }> }) {
  const { rowId } = await params;
  const screen = await splitScreen(rowId);
  if (!screen) notFound();
  const back = backHref((await searchParams).back, `/activity/${rowId}`);
  // The clock, read once here: days in this year show without it.
  const year = yearIn(new Date());
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Split" back={{ href: back, label: "Back" }} />
      <RowSummary row={screen.sheet.row} year={year} />
      <SplitSheet sheet={screen.sheet} people={screen.people} />
    </div>
  );
}
