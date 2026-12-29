import { BottomBar, Sidebar } from "@/components/app-shell/nav";
import { ownerDb } from "@/lib/server/db";
import { readTab } from "@/lib/server/labels/read";
import { requireUser } from "@/lib/server/session";
import { TabProvider } from "@/lib/tab/store";

/**
 * The app around every signed-in screen: a bottom bar on a phone, a sidebar on
 * a laptop. Signed out, every screen in here sends you to /sign-in.
 */
export default async function AppLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const user = await requireUser();
  // Everything the screens show, read as you (your rows only); changes go through the write path's actions.
  const view = await readTab(ownerDb(), user.id);
  return (
    <TabProvider initial={view}>
    <div className="flex min-h-dvh">
      <Sidebar />
      <main className="min-w-0 flex-1 pb-[calc(5rem+env(safe-area-inset-bottom))] md:pb-12">
        <div className="mx-auto w-full max-w-2xl px-4 pt-6 md:px-10 md:pt-12">{children}</div>
      </main>
      <BottomBar />
    </div>
    </TabProvider>
  );
}
