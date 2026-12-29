import { cn } from "@/lib/utils";

/**
 * Empty, loading and error states. Copy names what happens next, never a
 * generic illustration.
 */
export function EmptyState({
  title,
  children,
  action,
  className,
}: {
  title: string;
  children?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      data-slot="empty-state"
      className={cn(
        "flex flex-col items-center gap-2 rounded-xl border border-dashed px-6 py-10 text-center",
        className,
      )}
    >
      <p className="text-title font-semibold">{title}</p>
      {children && <div className="max-w-sm text-muted-foreground">{children}</div>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

export function LoadingState({ rows = 4, label = "Loading" }: { rows?: number; label?: string }) {
  return (
    <div data-slot="loading-state" role="status" aria-label={label} className="flex flex-col gap-3">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-3 rounded-xl bg-card p-4">
          <div className="size-9 shrink-0 animate-pulse rounded-full bg-secondary" />
          <div className="flex flex-1 flex-col gap-2">
            <div className="h-3 w-2/5 animate-pulse rounded bg-secondary" />
            <div className="h-3 w-1/4 animate-pulse rounded bg-secondary" />
          </div>
          <div className="h-3 w-14 animate-pulse rounded bg-secondary" />
        </div>
      ))}
    </div>
  );
}

export function ErrorState({
  title = "Something went wrong",
  children,
  action,
}: {
  title?: string;
  children?: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <div
      data-slot="error-state"
      role="alert"
      className="flex flex-col items-center gap-2 rounded-xl bg-destructive-soft px-6 py-10 text-center"
    >
      <p className="text-title font-semibold text-destructive">{title}</p>
      {children && <div className="max-w-sm text-muted-foreground">{children}</div>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}
