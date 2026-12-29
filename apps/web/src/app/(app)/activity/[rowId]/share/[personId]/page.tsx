import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { PageHeader } from "@/components/page-header";
import { backHref } from "@/lib/back";
import { yearIn } from "@/lib/dates";
import { RowSummary } from "@/components/sheets/parts";
import { ShareSheet } from "@/components/sheets/share-sheet";
import { shareScreen } from "@/lib/server/labels/sheets";

export const metadata: Metadata = { title: "Share · Tab" };

export default async function SharePage({
  params,
  searchParams,
}: {
  params: Promise<{ rowId: string; personId: string }>;
  searchParams: Promise<{ back?: string | string[] }>;
}) {
  const { rowId, personId } = await params;
  const sheet = await shareScreen(rowId, personId);
  if (!sheet) notFound();
  const back = backHref((await searchParams).back, `/activity/${rowId}/split`);
  // The clock, read once here: days in this year show without it.
  const year = yearIn(new Date());
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={`${sheet.share.name}'s share`} back={{ href: back, label: "Back" }} />
      <RowSummary row={sheet.row} year={year} />
      <ShareSheet year={year} sheet={sheet} />
    </div>
  );
}
