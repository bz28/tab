"use client";

import { Check } from "lucide-react";
import Link from "next/link";

import { CategoryDot } from "@/components/category-dot";
import { Money } from "@/components/money";
import { RowBadge } from "@/components/row-badge";
import { badgesOf, type RowView } from "@/lib/tab/views";
import { cn } from "@/lib/utils";

/**
 * One row in a list: who, which account, its category, the amount and its
 * badges. In To review it shows the bank's guess and a ✓ Looks right button.
 */
export function RowItem({
  view,
  href,
  reviewing,
  selected,
  onLooksRight,
}: {
  view: RowView;
  href: string;
  reviewing: boolean;
  selected: boolean;
  onLooksRight: () => void;
}) {
  const { row, labels, category } = view;
  const counted = labels.type === "Spending" || labels.type === "Refund" || labels.type === "Income";
  const detail = [
    view.account?.name ?? "Unknown account",
    labels.type !== "Spending" ? labels.type : null,
  ].filter(Boolean);
  return (
    <li
      data-testid="activity-row"
      data-row-id={row.id}
      data-selected={selected || undefined}
      className={cn("relative flex items-center gap-2 pr-2", selected && "bg-accent")}
    >
      <Link
        href={href}
        data-row-link
        className={cn(
          "flex min-w-0 flex-1 items-center gap-3 py-3 pl-4 outline-none focus-visible:bg-accent",
          view.asBankLabeled && "text-muted-foreground",
          !reviewing && "pr-2",
        )}
      >
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="truncate font-medium">{row.name}</span>
          <span className="flex min-w-0 items-center gap-1.5 text-caption text-muted-foreground">
            <span className="truncate">{detail.join(" · ")}</span>
            {counted && (
              <>
                <span aria-hidden>·</span>
                <span className="inline-flex min-w-0 items-center gap-1">
                  <CategoryDot color={category?.color} />
                  <span className="truncate">
                    {category?.name ?? "No category"}
                    {reviewing && view.asIs && category ? "?" : ""}
                  </span>
                </span>
              </>
            )}
          </span>
        </span>
        <span className="flex shrink-0 flex-col items-end gap-1">
          <Money
            cents={row.amount}
            currency={row.currency}
            signed
            colorIn={!view.asBankLabeled}
            className={cn("font-medium", (labels.type === "Transfer" || view.asBankLabeled) && "text-muted-foreground")}
          />
          <span className="flex gap-1">
            {badgesOf(view).map((badge) => (
              <RowBadge key={badge.kind} badge={badge} />
            ))}
          </span>
        </span>
      </Link>
      {reviewing && (
        <button
          type="button"
          onClick={onLooksRight}
          disabled={Boolean(view.tie || view.pendingPick)}
          aria-label={`${row.name} looks right`}
          title={view.tie ? "Pick its match first" : view.pendingPick ? "Pick its pending charge first" : "Looks right"}
          className="tap flex size-10 shrink-0 items-center justify-center rounded-full border text-muted-foreground transition-colors hover:border-positive hover:bg-positive-soft hover:text-positive focus-visible:ring-[3px] focus-visible:ring-ring disabled:opacity-40"
        >
          <Check className="size-[18px]" aria-hidden />
        </button>
      )}
    </li>
  );
}
