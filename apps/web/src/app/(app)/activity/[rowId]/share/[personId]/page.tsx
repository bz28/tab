import { Screen } from "@/components/app-shell/screen";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { PageHeader } from "@/components/page-header";
import { SheetPageFrame } from "@/components/sheets/sheet-link";
import { shareRoute } from "@/components/sheets/routes";

export const metadata: Metadata = { title: "Share · Tab" };

/** Opened by its address: a page. Opened from a screen in Tab, the same content shows as a sheet over it (`@sheet`). */
export default async function SharePage({ params, searchParams }: { params: Promise<{ rowId: string; personId: string }>; searchParams: Promise<{ back?: string | string[] }> }) {
  const { rowId, personId } = await params;
  const route = await shareRoute(rowId, personId, await searchParams);
  if (!route) notFound();
  return (
    <Screen screen={{ screen: "shell" }}>
      <div className="flex flex-col gap-6">
        <PageHeader title={route.title} back={{ href: route.back, label: "Back" }} />
        <SheetPageFrame>{route.body}</SheetPageFrame>
      </div>
    </Screen>
  );
}
