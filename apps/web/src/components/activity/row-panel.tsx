"use client";

import { ME } from "@tab/ledger";
import Link from "next/link";

import { Avatar, MerchantTile } from "@/components/avatar";
import { CategoryDot } from "@/components/category-dot";
import { HeroMoney, Money } from "@/components/money";
import { Button } from "@/components/ui/button";
import { useTabView } from "@/lib/tab/store";
import { accountLabel, formatDay, linkOffer, personName, type RowView } from "@/lib/tab/views";

/**
 * A laptop's side panel on Activity: the selected row (J/K, or the first)
 * beside the list, with who it was for and the two things you do most, Split
 * and Looks right. Everything else is on the row's own screen (Open).
 */
export function RowPanel({
  view,
  href,
  splitHref,
  reviewing,
  onLooksRight,
}: {
  view: RowView;
  href: string;
  splitHref: string;
  reviewing: boolean;
  onLooksRight: () => void;
}) {
  const tab = useTabView();
  const { row, labels, category } = view;
  const splittable = labels.type === "Spending" && row.amount < 0;
  const yours = labels.shares.find((s) => s.person === ME);
  return (
    <aside
      aria-label="Selected row"
      data-testid="row-panel"
      className="sticky top-12 hidden flex-col gap-5 rounded-[18px] border bg-card p-5 lg:flex"
    >
      <div className="flex items-center gap-3">
        <MerchantTile name={row.name} logoUrl={row.logoUrl} size="lg" />
        <div className="flex min-w-0 flex-col">
          <span className="truncate text-title font-semibold">{row.name}</span>
          <span className="truncate text-caption text-muted-foreground">
            {accountLabel(view.account)} · {formatDay(view.date)}
          </span>
        </div>
      </div>
      <HeroMoney cents={row.amount} currency={row.currency} signed colorIn className="text-[3.25rem]" />
      {category && (
        <div className="flex items-center justify-between gap-3 text-caption">
          <span className="text-muted-foreground">Category</span>
          <span className="inline-flex items-center gap-1.5 font-medium">
            <CategoryDot color={category.color} />
            {category.name}
          </span>
        </div>
      )}
      {splittable && (
        <div className="flex flex-col gap-3 border-t pt-4">
          <span className="hero text-[1.5rem] leading-tight">Who was this for?</span>
          <ul className="flex flex-wrap gap-3">
            {labels.shares.map((share) => {
              const name = share.person === ME ? "You" : personName(tab.state, share.person);
              return (
                <li key={share.person} className="flex w-16 flex-col items-center gap-1 text-center">
                  <Avatar name={name} me={share.person === ME} />
                  <span className="max-w-full truncate text-caption font-semibold">{name.split(" ")[0]}</span>
                  <Money cents={Math.abs(share.amount)} className="text-[0.75rem] text-muted-foreground" />
                </li>
              );
            })}
          </ul>
          {yours && (
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-caption text-muted-foreground">Your share</span>
              <HeroMoney cents={Math.abs(yours.amount)} className="text-[2rem]" />
            </div>
          )}
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {splittable && (
          <Button asChild>
            <Link href={splitHref}>Split</Link>
          </Button>
        )}
        {linkOffer(view).linkable && (
          <Button asChild>
            <Link href={`${href.split("?")[0]}/link`}>Link</Link>
          </Button>
        )}
        {reviewing && view.toReview && !view.tie && !view.pendingPick && (
          <Button variant="secondary" onClick={onLooksRight}>
            Looks right
          </Button>
        )}
        <Button asChild variant="ghost">
          <Link href={href}>Open</Link>
        </Button>
      </div>
    </aside>
  );
}
