"use client";

import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useSyncExternalStore } from "react";
import { Drawer } from "vaul";

import { cn } from "@/lib/utils";

const LAPTOP = "(min-width: 1024px)";
const subscribe = (onChange: () => void) => {
  const query = window.matchMedia(LAPTOP);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
};

/**
 * Split, Link or a share opened from a screen in Tab: a sheet over that
 * screen, so you keep your place. A bottom sheet on a phone (drag it down to
 * close), a side panel on a laptop (Vaul, shadcn's Drawer). Closing goes back
 * to the screen underneath; Back inside goes where the page's Back would.
 * Rendered in place (no portal), inside the page's main area.
 */
export function SheetRoute({ title, back, body }: { title: string; back: string; body: React.ReactNode }) {
  const router = useRouter();
  const [open, setOpen] = useState(true);
  const laptop = useSyncExternalStore(subscribe, () => window.matchMedia(LAPTOP).matches, () => false);
  return (
    <Drawer.Root
      open={open}
      onOpenChange={setOpen}
      direction={laptop ? "right" : "bottom"}
      // Once it has slid away, the screen underneath is the one you came from.
      onAnimationEnd={(isOpen) => {
        if (!isOpen) router.back();
      }}
    >
      <Drawer.Overlay className="fixed inset-0 z-50 bg-scrim" />
      <Drawer.Content
        aria-describedby={undefined}
        data-testid="sheet"
        data-sheet
        className={cn(
          "fixed z-50 flex flex-col bg-background outline-none",
          laptop
            ? "inset-y-0 right-0 w-[30rem] max-w-full border-l shadow-2xl"
            : "inset-x-0 bottom-0 max-h-[92dvh] rounded-t-[24px] pb-[env(safe-area-inset-bottom)]",
        )}
      >
        {!laptop && <div aria-hidden className="mx-auto mt-3 h-1.25 w-9 shrink-0 rounded-full bg-input" />}
        {/* No bottom padding on the scroller: a sticky Save bar sits on its very bottom edge, so nothing scrolls by beneath it. The room at the end is a spacer. */}
        <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-5 pt-4 lg:px-7 lg:pt-8">
          <header className="flex flex-col gap-1">
            <Link
              href={back}
              className="tap -ml-1.5 inline-flex h-8 w-fit items-center gap-0.5 rounded-md pr-2 text-body text-muted-foreground transition-colors hover:text-foreground"
            >
              <ChevronLeft className="size-4" aria-hidden />
              Back
            </Link>
            <Drawer.Title asChild>
              <h1 className="hero text-[2rem] leading-tight">{title}</h1>
            </Drawer.Title>
          </header>
          {body}
          <div aria-hidden className="-mt-5 h-8 shrink-0" />
        </div>
      </Drawer.Content>
    </Drawer.Root>
  );
}
