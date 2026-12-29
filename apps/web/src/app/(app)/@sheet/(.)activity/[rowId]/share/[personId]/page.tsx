import { shareRoute } from "@/components/sheets/routes";
import { SheetRoute } from "@/components/sheets/sheet-route";

/** Share, opened from a screen in Tab: a sheet over that screen (bottom on a phone, a side panel on a laptop). */
export default async function ShareSheet({ params, searchParams }: { params: Promise<{ rowId: string; personId: string }>; searchParams: Promise<{ back?: string | string[] }> }) {
  const { rowId, personId } = await params;
  const route = await shareRoute(rowId, personId, await searchParams);
  // Not yours or not there: the page itself says so (its own address, opened in full).
  if (!route) return <SheetRoute title="Not found" back="/activity" body={<p className="text-muted-foreground">This row isn&apos;t here.</p>} />;
  return <SheetRoute {...route} />;
}
