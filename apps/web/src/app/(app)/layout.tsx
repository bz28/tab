import { BottomBar, Sidebar } from "@/components/app-shell/nav";

/** The app around every signed-in screen: a bottom bar on a phone, a sidebar on a laptop. */
export default function AppLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <div className="flex min-h-dvh">
      <Sidebar />
      <main className="min-w-0 flex-1 pb-[calc(5rem+env(safe-area-inset-bottom))] md:pb-12">
        <div className="mx-auto w-full max-w-2xl px-4 pt-6 md:px-10 md:pt-12">{children}</div>
      </main>
      <BottomBar />
    </div>
  );
}
