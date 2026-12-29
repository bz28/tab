import { ChevronLeft } from "lucide-react";
import Link from "next/link";

/** A screen's title, with an optional action on the right and a way back for pages underneath. */
export function PageHeader({
  title,
  action,
  back,
}: {
  title: string;
  action?: React.ReactNode;
  back?: { href: string; label: string };
}) {
  return (
    <header className="flex flex-col gap-1">
      {back && (
        <Link
          href={back.href}
          className="tap -ml-1.5 inline-flex h-8 w-fit items-center gap-0.5 rounded-md pr-2 text-caption font-medium text-primary"
        >
          <ChevronLeft className="size-4" aria-hidden />
          {back.label}
        </Link>
      )}
      <div className="flex min-h-10 items-center justify-between gap-4">
        <h1 className="text-heading font-semibold tracking-tight">{title}</h1>
        {action}
      </div>
    </header>
  );
}
