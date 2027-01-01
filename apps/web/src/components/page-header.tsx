import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import { formatCount } from "@/lib/counts";

/** A screen's title (Instrument Serif), with an optional action on the right and a way back for pages underneath. */
export function PageHeader({
  title,
  action,
  back,
  count,
  leading,
  subtitle,
  level = 1,
}: {
  title: React.ReactNode;
  action?: React.ReactNode;
  back?: { href: string; label: string };
  /** Beside the title, smaller and quiet: To review's count. */
  count?: number | undefined;
  /** Before the title: a row's merchant tile. */
  leading?: React.ReactNode;
  /** Under the title, quiet: what the screen shows ("All payments · 31 · Nov 20 – Jan 2"). */
  subtitle?: React.ReactNode;
  /** 2 when something else on the page is its one h1 (Insights with a category open: the category is the page). */
  level?: 1 | 2;
}) {
  const Heading = level === 1 ? "h1" : "h2";
  return (
    <header className="flex flex-col gap-1">
      {back && (
        <Link
          href={back.href}
          className="tap -ml-1.5 inline-flex h-8 w-fit items-center gap-0.5 rounded-md pr-2 text-body text-muted-foreground transition-colors hover:text-foreground"
        >
          <ChevronLeft className="size-4" aria-hidden />
          {back.label}
        </Link>
      )}
      <div className="flex min-h-10 items-center justify-between gap-4">
        {leading}
        <Heading className="hero min-w-0 flex-1 text-[2.25rem] leading-[1.05] md:text-[2.5rem]">
          {title}
          {count !== undefined && <span className="ml-2 text-[0.6em] text-muted-foreground">{formatCount(count)}</span>}
        </Heading>
        {action}
      </div>
      {subtitle && <p className="text-caption text-muted-foreground tabular-nums">{subtitle}</p>}
    </header>
  );
}
