"use client";

import { cn } from "@/lib/utils";

/** An on/off switch, a whole row you tap (44px), for "Only Chase College ··3955". */
export function RuleSwitch({ checked, onChange, children }: { checked: boolean; onChange: (on: boolean) => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="tap flex min-h-11 items-center justify-between gap-3 rounded-lg text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring"
    >
      <span className="min-w-0 text-body">{children}</span>
      <span aria-hidden className={cn("relative inline-flex h-6 w-10 shrink-0 rounded-full transition-colors duration-150", checked ? "bg-primary" : "bg-secondary ring-1 ring-border ring-inset")}>
        <span className={cn("absolute top-0.5 left-0.5 size-5 rounded-full bg-card shadow-sm transition-transform duration-150 ease-out", checked && "translate-x-4")} />
      </span>
    </button>
  );
}
