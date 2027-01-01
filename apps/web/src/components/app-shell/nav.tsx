"use client";

import { ChartColumn, House, Inbox, Landmark, List, Tags, Users } from "lucide-react";
import Link from "next/link";
import { usePathname, useSearchParams, useSelectedLayoutSegments } from "next/navigation";

import { countWords } from "@/components/review/queue";
import { notSaved, queueCounts, reviewQueue } from "@/lib/tab/review";
import { useTabView } from "@/lib/tab/store";
import { categoriesHref } from "@/lib/tab/views";
import { cn } from "@/lib/utils";
import { formatCount } from "@/lib/counts";

export const navItems = [
  { href: "/", label: "Home", icon: House },
  { href: "/review", label: "To review", icon: Inbox },
  { href: "/activity", label: "Activity", icon: List },
  { href: "/insights", label: "Insights", icon: ChartColumn },
  { href: "/people", label: "People", icon: Users },
  { href: "/accounts", label: "Accounts", icon: Landmark },
] as const;

/** A tab is current on its own page and on every page under it (Accounts › Categories). */
export function isCurrent(href: string, pathname: string) {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}

/** Of some places, the one a page is in: the most specific that holds it (Categories over Accounts, where both are listed). */
export function currentOf(hrefs: readonly string[], pathname: string): string | null {
  return hrefs.filter((href) => isCurrent(href, pathname)).sort((a, b) => b.length - a.length)[0] ?? null;
}

/** The laptop's sidebar lists Categories too, beside Insights (on a phone, Accounts & settings in Home's header leads there). */
export const sidebarItems = [
  ...navItems.slice(0, 4),
  { href: "/accounts/categories", label: "Categories", icon: Tags },
  ...navItems.slice(4),
] as const;

/**
 * The phone's five places, the most a bottom bar holds: Home, Activity, To review (with its count), People and Insights.
 * Accounts & settings (Categories inside it) is the gear in Home's header on a phone; the laptop's sidebar keeps every place.
 */
export const phoneItems = [
  { href: "/", label: "Home", icon: House },
  { href: "/activity", label: "Activity", icon: List },
  { href: "/review", label: "To review", icon: Inbox },
  { href: "/people", label: "People", icon: Users },
  { href: "/insights", label: "Insights", icon: ChartColumn },
] as const;

/**
 * The phone's bottom bar: `phoneItems`, To review with the queue's count (the same number as the laptop's sidebar,
 * Home and To review's header), so a half-done run is one tap away. Hidden on To review itself: one card at a time,
 * full screen, Close takes you back.
 */
export function BottomBar() {
  const pathname = usePathname();
  const counts = queueCounts(reviewQueue(useTabView()));
  const reviewCount = counts.left;
  if (isCurrent("/review", pathname)) return null;
  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-40 border-t bg-background/92 pb-[env(safe-area-inset-bottom)] backdrop-blur-md md:hidden"
    >
      <ul className="mx-auto grid max-w-md grid-cols-5">
        {phoneItems.map(({ href, label, icon: Icon }) => {
          const current = isCurrent(href, pathname);
          const count = href === "/review" ? reviewCount : 0;
          return (
            <li key={href}>
              <Link
                href={href}
                aria-current={current ? "page" : undefined}
                // Said as "To review, 17 to do" (the queue's own words, `countWords`), never "17To review".
                aria-label={count > 0 ? `${label}, ${countWords(counts)}` : undefined}
                className={cn(
                  "flex h-16 flex-col items-center justify-center gap-1 text-[0.6875rem] transition-colors",
                  current ? "font-semibold text-foreground" : "font-medium text-muted-foreground hover:text-foreground",
                )}
              >
                <span className="relative">
                  <Icon className="size-[22px]" strokeWidth={current ? 2 : 1.5} aria-hidden />
                  {count > 0 && (
                    <span
                      data-testid="tab-review-count"
                      aria-hidden
                      className="absolute -top-1.5 left-3.5 min-w-5 rounded-full bg-attention-soft px-1.5 text-center text-[0.6875rem] leading-5 font-semibold text-attention tabular-nums"
                    >
                      {count > 99 ? `${formatCount(99)}+` : formatCount(count)}
                    </span>
                  )}
                </span>
                <span className="max-w-full truncate px-0.5">{label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/**
 * The laptop's sidebar: the same places plus To review, with the queue's count (the same number Home and To review
 * show) beside it, and under it how many of those are answered but not saved yet.
 */
export function Sidebar() {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const here = currentOf(sidebarItems.map((i) => i.href), pathname);
  // Categories comes back to the screen you opened it from ("‹ Insights"); on Categories itself it keeps its own way back.
  const hrefOf = (href: string) =>
    href !== "/accounts/categories" ? href : here === href ? `${pathname}${search ? `?${search}` : ""}` : categoriesHref(`${pathname}${search ? `?${search}` : ""}`);
  const queue = reviewQueue(useTabView());
  const reviewCount = queueCounts(queue).left;
  // Of those, the answers not saved yet: said under To review, in amber, while any wait.
  const unsaved = notSaved(queue).length;
  return (
    <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col gap-8 border-r px-4 py-8 md:flex">
      <Link href="/" className="hero w-fit px-3 text-[1.75rem]">
        Tab
      </Link>
      <nav aria-label="Main">
        <ul className="flex flex-col gap-1">
          {sidebarItems.map(({ href, label, icon: Icon }) => {
            const current = href === here;
            return (
              <li key={href} className="relative">
                <Link
                  href={hrefOf(href)}
                  aria-current={current ? "page" : undefined}
                  className={cn(
                    "flex h-11 items-center gap-3 rounded-xl px-3 transition-colors",
                    current ? "bg-primary-soft font-semibold text-foreground" : "font-medium text-muted-foreground hover:bg-accent hover:text-foreground",
                  )}
                >
                  <Icon className="size-[18px]" strokeWidth={current ? 2 : 1.5} aria-hidden />
                  {label}
                </Link>
                {/* Beside the link, not in it, so the link's name stays "To review". */}
                {href === "/review" && reviewCount > 0 && (
                  <span
                    data-testid="nav-review-count"
                    aria-label={`${formatCount(reviewCount)} to review`}
                    className="pointer-events-none absolute top-5.5 right-3 -translate-y-1/2 rounded-full bg-attention-soft px-2 py-0.5 text-caption font-medium text-attention tabular-nums"
                  >
                    {formatCount(reviewCount)}
                  </span>
                )}
                {href === "/review" && unsaved > 0 && (
                  <p data-testid="nav-not-saved" className="pl-[2.625rem] text-caption font-medium text-attention">
                    {formatCount(unsaved)} not saved
                  </p>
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
  const wide = segments.length === 0 || (segments.length === 1 && segments[0] === "review");
  // Activity is a table beside a row on a laptop: it takes the whole width there is (its columns follow the table's
  // own width, not the window's), with a little less margin, so the table has the room rather than the edges; past
  // 100rem (a big monitor) it stops growing, so a row stays one glance from name to amount. Insights, a table beside a
  // category, is wide too.
  const activity = segments.length === 1 && segments[0] === "activity";
  const widest = segments.length === 1 && segments[0] === "insights";
  return <div className={cn("mx-auto w-full px-4 pt-6 md:px-10 md:pt-12", activity ? "max-w-[100rem] lg:px-8" : widest ? "max-w-7xl" : wide ? "max-w-6xl" : "max-w-2xl")}>{children}</div>;
}
