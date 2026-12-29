import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { PageHeader } from "@/components/page-header";
import { backHref } from "@/lib/back";
import { yearIn } from "@/lib/dates";
import { LinkSheet } from "@/components/sheets/link-sheet";
import { RowSummary } from "@/components/sheets/parts";
import { linkScreen } from "@/lib/server/labels/sheets";

export const metadata: Metadata = { title: "Link · Tab" };

export default async function LinkPage({
  params,
  searchParams,
}: {
  params: Promise<{ rowId: string }>;
  searchParams: Promise<{ back?: string | string[]; person?: string | string[] }>;
}) {
  const { rowId } = await params;
  const screen = await linkScreen(rowId);
  if (!screen) notFound();
  const query = await searchParams;
  // The clock, read once here: days in this year show without it.
  const year = yearIn(new Date());
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Link" back={{ href: backHref(query.back, `/activity/${rowId}`), label: "Back" }} />
      <RowSummary row={screen.sheet.row} year={year} />
      <LinkSheet year={year} sheet={screen.sheet} owing={screen.owing} focus={typeof query.person === "string" ? query.person : null} />
    </div>
  );
}
