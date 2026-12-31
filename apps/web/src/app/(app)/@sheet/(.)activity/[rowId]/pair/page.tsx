import { pairRoute } from "@/components/sheets/routes";
import { SheetRoute } from "@/components/sheets/sheet-route";

/** Same money as, opened from a screen in Tab: a sheet over that screen (bottom on a phone, a side panel on a laptop). */
export default async function PairSheet({ params, searchParams }: { params: Promise<{ rowId: string }>; searchParams: Promise<{ back?: string | string[] }> }) {
  const { rowId } = await params;
  const route = await pairRoute(rowId, await searchParams);
  // Not yours or not there: the page itself says so (its own address, opened in full).
  if (!route) return <SheetRoute title="Not found" back="/activity" body={<p className="text-muted-foreground">This row isn&apos;t here.</p>} />;
  return <SheetRoute {...route} />;
}
