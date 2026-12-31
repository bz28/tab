import { LiveData, SyncBanner } from "@/components/app-shell/live-data";
import { BottomBar, PageWidth, Sidebar } from "@/components/app-shell/nav";
import { UnsavedBar } from "@/components/app-shell/unsaved-bar";
import { ownerDb } from "@/lib/server/db";
import { readTab } from "@/lib/server/labels/read";
import { freshness } from "@/lib/server/plaid/status";
import { requireUser } from "@/lib/server/session";
import { todayIn } from "@/lib/dates";
import { TabProvider } from "@/lib/tab/store";
import { TodayProvider } from "@/lib/tab/today";

/**
 * The app around every signed-in screen: a bottom bar on a phone, a sidebar on
 * a laptop. Signed out, every screen in here sends you to /sign-in. `sheet`
 * is Split, Link or a share opened from a screen, shown over it.
 */
export default async function AppLayout({ children, sheet }: Readonly<{ children: React.ReactNode; sheet: React.ReactNode }>) {
  const user = await requireUser();
  // What's changed and what's still syncing: read first, so a change landing mid-render shows as a new stamp (L1).
  // One moment for both: the stamp names today, so the day turning refreshes today on every screen (LiveData).
  const now = new Date();
  const fresh = await freshness(ownerDb(), user.id, now);
  // Everything the screens show, read as you (your rows only); changes go through the write path's actions.
  const view = await readTab(ownerDb(), user.id);
  // Today in New York, read once here: every date on every screen says its year when it isn't this one.
  const today = todayIn(now);
  return (
    <TodayProvider today={today}>
    <TabProvider initial={view}>
    <LiveData fresh={fresh} />
    <div className="flex min-h-dvh">
      <Sidebar />
      <main className="min-w-0 flex-1 pb-[calc(var(--bottom-bars)+1rem+env(safe-area-inset-bottom))] md:pb-12">
        <PageWidth>
          {/* To review's answers not saved yet, said on every screen (above the tabs on a phone). */}
          <UnsavedBar />
          <SyncBanner pulling={fresh.pulling} trouble={fresh.trouble} />
          {children}
        </PageWidth>
        {/* Split, Link or a share opened from a screen: a sheet over it (@sheet, intercepting routes). */}
        {sheet}
      </main>
      <BottomBar />
    </div>
    </TabProvider>
    </TodayProvider>
  );
}
