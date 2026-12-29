"use client";

import { Check, Split } from "lucide-react";
import Link from "next/link";
import { useRef, useState } from "react";

import { MerchantTile } from "@/components/avatar";
import { CategoryDot } from "@/components/category-dot";
import { Money } from "@/components/money";
import { RowBadge } from "@/components/row-badge";
import { badgesOf, type RowView } from "@/lib/tab/views";
import { cn } from "@/lib/utils";

/** How far a row must travel before letting go does its action. */
export const SWIPE_AT = 96;

/**
 * One row in a list: the merchant's logo (or its initial), who, which account,
 * its category, the amount and its badges. In To review it shows the bank's
 * guess and a ✓ Looks right button, and swipes: right is Looks right, left is
 * Split. The ✓ and the row's own screen do the same for anyone who doesn't swipe.
 */
export function RowItem({
  view,
  href,
  reviewing,
  selected,
  onLooksRight,
  onSplit,
}: {
  view: RowView;
  href: string;
  reviewing: boolean;
  selected: boolean;
  onLooksRight: () => void;
  /** Swipe left in To review. */
  onSplit?: () => void;
}) {
  const { row, labels, category } = view;
  const counted = labels.type === "Spending" || labels.type === "Refund" || labels.type === "Income";
  const detail = [view.account?.name ?? "Unknown account", labels.type !== "Spending" ? labels.type : null].filter(Boolean);
  const canLooksRight = !view.tie && !view.pendingPick;
  const swipe = useSwipe({
    enabled: reviewing,
    onRight: canLooksRight ? onLooksRight : undefined,
    onLeft: onSplit,
  });
  return (
    <li
      data-testid="activity-row"
      data-row-id={row.id}
      data-selected={selected || undefined}
      className="relative overflow-hidden"
    >
      {reviewing && swipe.dx !== 0 && (
        <div aria-hidden className="absolute inset-0 flex items-stretch justify-between text-caption font-semibold">
          <span
            className={cn(
              "flex w-1/2 flex-col items-start justify-center gap-0.5 pl-5 text-white",
              swipe.dx > 0 ? (canLooksRight ? "bg-positive" : "bg-muted-foreground") : "invisible",
            )}
          >
            <Check className="size-4" />
            {canLooksRight ? "Looks right" : "Pick its match first"}
          </span>
          <span className={cn("flex w-1/2 flex-col items-end justify-center gap-0.5 pr-5 bg-primary text-primary-foreground", swipe.dx >= 0 && "invisible")}>
            <Split className="size-4" />
            Split
          </span>
        </div>
      )}
      <div
        {...swipe.handlers}
        style={swipe.dx ? { transform: `translateX(${swipe.dx}px)` } : undefined}
        className={cn(
          "relative flex items-center gap-2 bg-background",
          swipe.settling && "transition-transform duration-200 ease-out",
          reviewing && "touch-pan-y",
          selected && "bg-accent",
        )}
      >
        <Link
          href={href}
          data-row-link
          draggable={false}
          onClickCapture={swipe.swallowClick}
          className={cn(
            "flex min-w-0 flex-1 items-center gap-3 rounded-lg py-3 pl-1 outline-none focus-visible:bg-accent",
            view.asBankLabeled && "text-muted-foreground",
            !reviewing && "pr-1",
          )}
        >
          <MerchantTile name={row.name} logoUrl={row.logoUrl} className={cn(view.asBankLabeled && "opacity-60")} />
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
            disabled={!canLooksRight}
            aria-label={`${row.name} looks right`}
            title={view.tie ? "Pick its match first" : view.pendingPick ? "Pick its pending charge first" : "Looks right"}
            className="tap press flex size-10 shrink-0 items-center justify-center rounded-full border border-input text-muted-foreground hover:border-positive hover:bg-positive-soft hover:text-positive focus-visible:ring-[3px] focus-visible:ring-ring disabled:opacity-40"
          >
            <Check className="size-[18px]" aria-hidden />
          </button>
        )}
      </div>
    </li>
  );
}

/**
 * A sideways swipe on a row: follows the finger, and past SWIPE_AT on letting
 * go does that side's action; short of it, springs back. Up and down stay the
 * page's scroll (touch-action: pan-y). A swipe never also opens the row.
 */
function useSwipe({ enabled, onRight, onLeft }: { enabled: boolean; onRight?: (() => void) | undefined; onLeft?: (() => void) | undefined }) {
  const [dx, setDx] = useState(0);
  const [settling, setSettling] = useState(false);
  const start = useRef<{ x: number; y: number; id: number } | null>(null);
  const sideways = useRef(false);
  const swiped = useRef(false);

  const end = (commit: boolean) => {
    const moved = dx;
    start.current = null;
    setSettling(true);
    setDx(0);
    if (!sideways.current) return;
    sideways.current = false;
    swiped.current = true;
    if (!commit) return;
    if (moved >= SWIPE_AT) onRight?.();
    else if (moved <= -SWIPE_AT) onLeft?.();
  };

  const handlers = enabled
    ? {
        onPointerDown: (e: React.PointerEvent) => {
          if (e.button !== 0) return;
          start.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
          sideways.current = false;
          swiped.current = false;
          setSettling(false);
        },
        onPointerMove: (e: React.PointerEvent) => {
          const s = start.current;
          if (!s || s.id !== e.pointerId) return;
          const x = e.clientX - s.x;
          const y = e.clientY - s.y;
          if (!sideways.current) {
            if (Math.abs(y) > 10 && Math.abs(y) > Math.abs(x)) return void (start.current = null);
            if (Math.abs(x) < 10) return;
            sideways.current = true;
            (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
          }
          // Only the sides that do something move freely; the other resists.
          const free = (x > 0 && onRight) || (x < 0 && onLeft);
          setDx(free ? x : x / 4);
        },
        onPointerUp: () => end(true),
        onPointerCancel: () => end(false),
      }
    : {};

  return {
    dx,
    settling,
    handlers,
    swallowClick: (e: React.MouseEvent) => {
      if (!swiped.current) return;
      swiped.current = false;
      e.preventDefault();
      e.stopPropagation();
    },
  };
}
