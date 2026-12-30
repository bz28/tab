"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";

import type { Freshness, Pulling } from "@/lib/server/plaid/status";
import { useTabStore } from "@/lib/tab/store";

/** How often to ask what's changed: often while a bank's history is coming in, now and then otherwise. */
export const POLL_MS = { pulling: 3_000, idle: 10_000 } as const;

/**
 * Keeps every screen current without a reload (L1). The layout renders with
 * a stamp of everything the screens show; this asks the server for the stamp
 * now and then (and when you come back to the tab), and when it differs,
 * refreshes the app's server data, which starts the screens' store afresh.
 * That covers rows a Plaid ping brought in after the page loaded, the daily
 * sync, a change made in another tab, and connecting or disconnecting. It
 * waits while one of your changes is on its way, and only asks while the
 * page is in view.
 */
export function LiveData({ fresh }: { fresh: Freshness }) {
  const router = useRouter();
  const store = useTabStore();
  const pulling = fresh.pulling.length > 0;
  useEffect(() => {
    let timer: number | undefined;
    let stopped = false;
    const check = async () => {
      window.clearTimeout(timer);
      if (document.visibilityState === "visible") {
        const res = await fetch("/api/plaid/status", { cache: "no-store" }).catch(() => null);
        const now = res?.ok ? ((await res.json().catch(() => null)) as Freshness | null) : null;
        if (stopped) return;
        if (now && now.stamp !== fresh.stamp && store.getSaving() === 0) router.refresh();
      }
      if (!stopped) timer = window.setTimeout(check, pulling ? POLL_MS.pulling : POLL_MS.idle);
    };
    timer = window.setTimeout(check, pulling ? POLL_MS.pulling : POLL_MS.idle);
    const onShow = () => {
      if (document.visibilityState === "visible") void check();
    };
    document.addEventListener("visibilitychange", onShow);
    window.addEventListener("focus", onShow);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onShow);
      window.removeEventListener("focus", onShow);
    };
  }, [fresh.stamp, pulling, router, store]);
  return null;
}

/** "Pulling your Chase history… 412 rows so far." */
export function pullingWords(p: Pulling): string {
  const rows = p.rows === 0 ? "" : ` ${new Intl.NumberFormat("en-US").format(p.rows)} ${p.rows === 1 ? "row" : "rows"} so far.`;
  return `Pulling your ${p.institution} history…${rows}`;
}

/** The quiet note on Home and Activity while a bank's first pull runs (L2): it isn't broken, it's on its way. */
export function SyncBanner({ pulling }: { pulling: Pulling[] }) {
  const path = usePathname();
  if (pulling.length === 0 || (path !== "/" && path !== "/activity")) return null;
  return (
    <div role="status" data-testid="sync-banner" className="mb-4 flex items-start gap-2.5 rounded-xl border bg-card px-4 py-3 text-caption text-muted-foreground">
      <span className="mt-1.5 inline-block size-1.5 shrink-0 animate-pulse rounded-full bg-link" aria-hidden />
      <span>
        {pulling.map((p) => (
          <span key={p.institution} className="block font-medium text-foreground tabular-nums">
            {pullingWords(p)}
          </span>
        ))}
        <span className="block">Rows show up here as they arrive. It can take a few minutes.</span>
      </span>
    </div>
  );
}
