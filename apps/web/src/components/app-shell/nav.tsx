"use client";

import { House, Landmark, List, Users } from "lucide-react";
import Link from "next/link";
import { usePathname, useSelectedLayoutSegments } from "next/navigation";

import { useTabView } from "@/lib/tab/store";
import { toReviewCount } from "@/lib/tab/views";
import { cn } from "@/lib/utils";

export const navItems = [
  { href: "/", label: "Home", icon: House },
  { href: "/activity", label: "Activity", icon: List },
  { href: "/people", label: "People", icon: Users },
  { href: "/accounts", label: "Accounts", icon: Landmark },
] as const;

/** A tab is current on its own page and on every page under it (Accounts › Categories). */
export function isCurrent(href: string, pathname: string) {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}

/** The phone's bottom bar. */
export function BottomBar() {
  const pathname = usePathname();
  // To review is one card at a time, full screen: Close takes you back.
  if (isCurrent("/review", pathname)) return null;
  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-40 border-t bg-background/92 pb-[env(safe-area-inset-bottom)] backdrop-blur-md md:hidden"
    >
      <ul className="mx-auto grid max-w-md grid-cols-4">
        {navItems.map(({ href, label, icon: Icon }) => {
          const current = isCurrent(href, pathname);
          return (
            <li key={href}>
              <Link
                href={href}
                aria-current={current ? "page" : undefined}
                className={cn(
                  "flex h-16 flex-col items-center justify-center gap-1 text-[0.6875rem] transition-colors",
                  current ? "font-semibold text-foreground" : "font-medium text-muted-foreground hover:text-foreground",
                )}
              >
                <Icon className="size-[22px]" strokeWidth={current ? 2 : 1.5} aria-hidden />
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** The laptop's sidebar: the same four places, with how many rows wait in To review beside Activity. */
export function Sidebar() {
  const pathname = usePathname();
  const reviewCount = toReviewCount(useTabView());
  return (
    <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col gap-8 border-r px-4 py-8 md:flex">
      <Link href="/" className="hero w-fit px-3 text-[1.75rem]">
        Tab
      </Link>
      <nav aria-label="Main">
        <ul className="flex flex-col gap-1">
          {navItems.map(({ href, label, icon: Icon }) => {
            const current = isCurrent(href, pathname);
            return (
              <li key={href} className="relative">
                <Link
                  href={href}
                  aria-current={current ? "page" : undefined}
                  className={cn(
                    "flex h-11 items-center gap-3 rounded-xl px-3 transition-colors",
                    current ? "bg-primary-soft font-semibold text-foreground" : "font-medium text-muted-foreground hover:bg-accent hover:text-foreground",
                  )}
                >
                  <Icon className="size-[18px]" strokeWidth={current ? 2 : 1.5} aria-hidden />
                  {label}
                </Link>
                {/* Beside the link, not in it, so the link's name stays "Activity". */}
                {href === "/activity" && reviewCount > 0 && (
                  <span
                    data-testid="nav-review-count"
                    aria-label={`${reviewCount} to review`}
                    className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 rounded-full bg-attention-soft px-2 py-0.5 text-caption font-medium text-attention tabular-nums"
                  >
                    {reviewCount}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      </nav>
    </aside>
  );
}

/** Home, Activity and To review use a laptop's width (two columns); every other screen keeps a comfortable reading width. */
export function PageWidth({ children }: { children: React.ReactNode }) {
  // The screen's own segments, not the address: with a sheet open over Activity the address is the sheet's,
  // but the screen underneath is still Activity and keeps its width.
  const segments = useSelectedLayoutSegments();
  const wide = segments.length === 0 || (segments.length === 1 && (segments[0] === "activity" || segments[0] === "review"));
  return <div className={cn("mx-auto w-full px-4 pt-6 md:px-10 md:pt-12", wide ? "max-w-6xl" : "max-w-2xl")}>{children}</div>;
}
