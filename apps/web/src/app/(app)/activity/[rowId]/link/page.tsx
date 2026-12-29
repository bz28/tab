import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { PageHeader } from "@/components/page-header";
import { LinkSheet } from "@/components/sheets/link-sheet";
import { backHref, RowSummary } from "@/components/sheets/parts";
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
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Link" back={{ href: backHref(query.back, "/activity"), label: "Back" }} />
      <RowSummary row={screen.sheet.row} />
      <LinkSheet sheet={screen.sheet} owing={screen.owing} focus={typeof query.person === "string" ? query.person : null} />
    </div>
  );
}
