"use client";

import { Split } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";

import { CategoryPicker } from "@/components/activity/category-picker";
import { PendingPickCard } from "@/components/activity/pending-pick-card";
import { TieCard } from "@/components/activity/tie-card";
import { CategoryDot } from "@/components/category-dot";
import { HistoryList } from "@/components/history-list";
import { Term } from "@/components/info-tip";
import { Avatar, MerchantTile } from "@/components/avatar";
import { HeroMoney, Money } from "@/components/money";
import { PageHeader } from "@/components/page-header";
import { RowBadge } from "@/components/row-badge";
import { inputClass } from "@/components/sheet";
import { EmptyState } from "@/components/states";
import { Button } from "@/components/ui/button";
import { ME, openOn, owedOn, type RowType } from "@tab/ledger";
import type { TabView } from "@/lib/server/labels/read";
import { useTabStore, useTabView, type SavedResult } from "@/lib/tab/store";
import { accountLabel, badgesOf, categoryName, formatDay, linkOffer, startWords, personName, rowById, typesFor, type RowView } from "@/lib/tab/views";
import { cn } from "@/lib/utils";

function typeEffect(type: RowType, category: string | null): string {
  switch (type) {
    case "Spending":
      return category ? `Your share counts toward your spend, in ${category}.` : "Your share counts toward your spend.";
    case "Income":
      return "Money you earned. Not in your spend.";
    case "Transfer":
      return "Between my accounts. Not counted in any total.";
    case "Payback":
      return "Money in that pays back shares. Never counted as spend or income on its own.";
    case "Refund":
      return "Money back from a purchase. It lowers what that purchase cost.";
  }
}

/** One row: its type, category, note, shares, links and history, all editable here. */
export function RowDetail({ rowId }: { rowId: string }) {
  const tab = useTabView();
  const state = tab.state;
  const store = useTabStore();
  const params = useSearchParams();
  const [message, setMessage] = useState("");
  const backHref = `/activity${params.toString() ? `?${params.toString()}` : ""}`;
  const view = rowById(tab, rowId);

  if (!view) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title="Row" back={{ href: backHref, label: "Activity" }} />
        <EmptyState title="This row isn't here" action={<Button asChild variant="outline"><Link href="/activity">Back to Activity</Link></Button>}>
          <p>It may have been removed by the bank.</p>
        </EmptyState>
      </div>
    );
  }

  const { labels, row } = view;
  const change = async (outcome: Promise<SavedResult>) => {
    const result = await outcome;
    setMessage(result.ok ? "" : result.error);
  };
  const hasCategory = labels.type !== "Transfer" && labels.type !== "Payback";

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={row.name} back={{ href: backHref, label: "Activity" }} leading={<MerchantTile name={row.name} logoUrl={row.logoUrl} size="lg" />} />

      <div className="-mt-2 flex flex-col gap-2">
        <HeroMoney cents={row.amount} currency={row.currency} signed colorIn className="text-[4rem]" />
        {row.venmoNote && <p data-testid="venmo-note" className="text-muted-foreground">“{row.venmoNote}”</p>}
        <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-caption text-muted-foreground">
          <span>{accountLabel(view.account)}</span>
          <span aria-hidden>·</span>
          <span>{formatDay(view.date)}</span>
          {badgesOf(view).map((badge) => (
            <RowBadge key={badge.kind} badge={badge} />
          ))}
        </p>
        {row.pending && (
          <p className="text-caption text-muted-foreground">
            <Term name="pending" />: the bank hasn&apos;t finished it. It counts now; your labels carry over when it posts.
          </p>
        )}
      </div>

      {view.asBankLabeled && (
        <p data-testid="before-tab-note" className="rounded-lg bg-secondary px-3 py-2 text-caption text-muted-foreground">
          From before {startWords(state.startDate)}, when Tab starts for you (a week before you connected), as the bank labeled it. You
          can still change it.
        </p>
      )}

      {view.tie && <TieCard rowId={row.id} />}
      {view.pendingPick && <PendingPickCard rowId={row.id} />}

      {view.toReview && !view.tie && !view.pendingPick && (
        <div className="flex items-center justify-between gap-3 rounded-2xl bg-attention-soft/70 p-4">
          <p className="text-caption">
            <span className="font-medium">In <Term name="toReview" />.</span> It counts as yours, in the bank&apos;s category, until
            you say who it was for.
          </p>
          <Button asChild>
            <Link href={`/review?row=${encodeURIComponent(row.id)}`}>Review it</Link>
          </Button>
        </div>
      )}

      <Section title="Type">
        <div role="radiogroup" aria-label="Type" className="flex flex-wrap gap-2">
          {typesFor(row).map((type) => (
            <button
              key={type}
              type="button"
              role="radio"
              aria-checked={labels.type === type}
              onClick={() => change(store.change({ kind: "setType", rowId: row.id, type }))}
              className={cn(
                "tap press h-10 rounded-full px-4 text-caption font-medium outline-none focus-visible:ring-[3px] focus-visible:ring-ring",
                labels.type === type ? "bg-primary text-primary-foreground" : "bg-secondary text-secondary-foreground hover:bg-accent",
              )}
            >
              {type}
            </button>
          ))}
        </div>
        <p className="text-caption text-muted-foreground">{typeEffect(labels.type, labels.categoryId ? categoryName(state, labels.categoryId) : null)}</p>
      </Section>

      {hasCategory && (
        <Section title="Category">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <CategoryPicker
              value={labels.categoryId}
              onPick={(categoryId) => change(store.change({ kind: "setCategory", rowId: row.id, categoryId }))}
            />
            <span className="text-caption text-muted-foreground">
              {view.bankGuess ? <>The bank says: {view.bankGuess}</> : "The bank gave no category"}
            </span>
          </div>
        </Section>
      )}

      {message && (
        <p role="alert" className="text-caption text-destructive">
          {message}
        </p>
      )}

      <Section title="Note">
        <NoteField key={`${row.id}:${view.note ?? ""}`} initial={view.note ?? ""} onSave={(note) => change(store.change({ kind: "setNote", rowId: row.id, note }))} />
      </Section>

      <SharesSection view={view} tab={tab} />

      <LinksSection view={view} tab={tab} />

      {view.pairedWith && <PairSection view={view} tab={tab} query={params.toString()} />}

      <Section title="History">
        <HistoryList rowId={row.id} empty="Nothing changed yet. It's as the bank sent it." />
      </Section>
    </div>
  );
}

function Section({ title, id, children, action }: { title: React.ReactNode; id?: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <section id={id} className="flex scroll-mt-6 flex-col gap-3">
      <div className="flex min-h-6 items-center justify-between gap-3">
        <h2 className="text-[0.75rem] tracking-[0.04em] text-muted-foreground uppercase">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

function NoteField({ initial, onSave }: { initial: string; onSave: (note: string) => void }) {
  const [note, setNote] = useState(initial);
  return (
    <textarea
      aria-label="Note"
      value={note}
      onChange={(e) => setNote(e.target.value)}
      onBlur={() => note.trim() !== initial && onSave(note)}
      maxLength={500}
      rows={2}
      placeholder="Add a note (only you see it)"
      className={cn(inputClass, "h-auto min-h-16 resize-y py-2")}
    />
  );
}

function SharesSection({ view, tab }: { view: RowView; tab: TabView }) {
  const state = tab.state;
  const { labels, row } = view;
  if (labels.type !== "Spending" && labels.type !== "Refund") return null;
  const here = `/activity/${encodeURIComponent(row.id)}`;
  const back = `?back=${encodeURIComponent(here)}`;
  // A refund is split the way its charge is: Split opens the charge's.
  const splitOf = labels.refundOf ?? row.id;
  const splitButton = (
    <Button asChild variant="ghost" size="sm" className="-mr-2 h-8 text-link">
      <Link href={`/activity/${encodeURIComponent(splitOf)}/split${back}`}>
        <Split aria-hidden />
        Split
      </Link>
    </Button>
  );
  return (
    <Section id="shares" title={<Term name="share" label="Shares" />} action={splitButton}>
      <ul className="divide-y border-y">
        {labels.shares.map((share) => {
          const ref = { rowId: row.id, person: share.person };
          const owed = owedOn(state.ledger, ref);
          const open = openOn(state.ledger, ref);
          return (
            <li key={share.person} className="flex items-center gap-3 py-3">
              <Avatar name={personName(state, share.person)} me={share.person === ME} size="sm" />
              <span className="flex flex-1 flex-col">
                {share.person !== ME && owed > 0 && labels.type === "Spending" ? (
                  <Link href={`${here}/share/${encodeURIComponent(share.person)}${back}`} className="hit font-medium text-link">
                    {personName(state, share.person)}
                  </Link>
                ) : (
                  <span className="font-medium">{personName(state, share.person)}</span>
                )}
                {share.person !== ME && owed > 0 && (
                  <span className={cn("text-caption", open === 0 ? "text-positive" : "text-muted-foreground")}>
                    {open === 0 ? "Paid back" : open === owed ? <>Owes <Money cents={open} /></> : <>Paid back <Money cents={owed - open} />, owes <Money cents={open} /></>}
                  </span>
                )}
              </span>
              <Money cents={Math.abs(share.amount)} className="font-medium" />
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

function LinksSection({ view, tab }: { view: RowView; tab: TabView }) {
  const state = tab.state;
  const { row } = view;
  const fromThis = state.ledger.settlements.filter((s) => s.kind === "link" && s.paymentRowId === row.id);
  const toThis = state.ledger.settlements.filter((s) => "rowId" in s.share && s.share.rowId === row.id);
  // "$X left" is on money in that's still a payback (not set to Income).
  const left = view.labels.type === "Payback" && !view.labels.restIsIncome ? (view.left ?? 0) : 0;
  // Money in that can pay shares back (not a transfer or a refund) opens the Link sheet.
  const offer = linkOffer(view);
  const linkable = offer.linkable;
  const here = `/activity/${encodeURIComponent(row.id)}`;
  const linkHref = `${here}/link?back=${encodeURIComponent(here)}`;
  if (fromThis.length === 0 && toThis.length === 0 && left <= 0 && !linkable) return null;
  const linkButton = linkable ? (
    <Button asChild variant="ghost" size="sm" className="-mr-2 h-8 text-link">
      <Link href={linkHref}>Link</Link>
    </Button>
  ) : undefined;
  return (
    <Section title={<Term name="link" label="Links" />} action={linkButton}>
      {fromThis.length + toThis.length === 0 && left <= 0 ? (
        <p className="text-caption text-muted-foreground">Nothing linked yet.</p>
      ) : (
      <ul className="divide-y border-y">
        {fromThis.map((s, i) => {
          const target = "rowId" in s.share ? rowById(tab, s.share.rowId)?.row : undefined;
          const person = "rowId" in s.share ? personName(state, s.share.person) : "Starting balance";
          return (
            <li key={`from-${i}`} className="flex items-center justify-between gap-3 py-3">
              <span className="min-w-0">
                <span className="font-medium">{person}&apos;s share</span>
                {target && (
                  <Link href={`/activity/${encodeURIComponent(target.id)}`} className="hit block text-caption text-link">
                    <span className="block truncate">{target.name}</span>
                  </Link>
                )}
              </span>
              <Money cents={s.amount} className="font-medium" />
            </li>
          );
        })}
        {toThis.map((s, i) => {
          const person = "rowId" in s.share ? personName(state, s.share.person) : "";
          const fromView = s.kind === "link" ? rowById(tab, s.paymentRowId) : undefined;
          const from = fromView?.row;
          const how = s.kind === "cash" ? "paid in cash" : s.kind === "onMe" ? "on me" : "paid back";
          return (
            <li key={`to-${i}`} className="flex items-center justify-between gap-3 py-3">
              <span className="min-w-0">
                <span className="font-medium">
                  {person}, {how}
                </span>
                {from && (
                  <Link href={`/activity/${encodeURIComponent(from.id)}`} className="hit block text-caption text-link">
                    <span className="block truncate">
                      {from.name} · {accountLabel(fromView?.account)} · {formatDay(fromView?.date ?? "")}
                    </span>
                  </Link>
                )}
              </span>
              <Money cents={s.amount} className="font-medium" />
            </li>
          );
        })}
        {left > 0 && (
          <li className="flex items-center justify-between gap-3 py-3">
            <span className="flex flex-col">
              <Term name="xLeft" label="Not linked yet" className="font-medium" />
              {offer.left === "removed" ? (
                <span className="text-caption text-muted-foreground">The bank removed this payment, so it can&apos;t be linked</span>
              ) : offer.left === "link" ? (
                <Link href={linkHref} className="hit text-caption text-link">
                  Link it to what someone owes
                </Link>
              ) : (
                <span className="text-caption text-muted-foreground">Waiting to be linked</span>
              )}
            </span>
            <RowBadge badge={{ kind: "left", cents: left, currency: row.currency }} />
          </li>
        )}
      </ul>
      )}
    </Section>
  );
}

function PairSection({ view, tab, query }: { view: RowView; tab: TabView; query: string }) {
  const otherView = view.pairedWith ? rowById(tab, view.pairedWith) : undefined;
  const other = otherView?.row;
  if (!other) return null;
  return (
    <Section title="Same money">
      <Link
        href={`/activity/${encodeURIComponent(other.id)}${query ? `?${query}` : ""}`}
        className="flex items-center justify-between gap-3 rounded-2xl border bg-card px-4 py-3 transition-colors hover:bg-accent"
      >
        <span className="flex min-w-0 flex-col">
          <span className="truncate font-medium">{other.name}</span>
          <span className="flex items-center gap-1.5 text-caption text-muted-foreground">
            {accountLabel(otherView.account)} · {formatDay(otherView.date)}
            {otherView.category && (
              <>
                <span aria-hidden>·</span>
                <CategoryDot color={otherView.category.color} /> {otherView.category.name}
              </>
            )}
          </span>
        </span>
        <Money cents={other.amount} signed colorIn className="font-medium" />
      </Link>
      <p className="text-caption text-muted-foreground">
        {view.hidden
          ? "This row is the same money as that one, so it's a transfer: kept, but out of your totals."
          : view.labels.type === "Transfer"
            ? "Money moved between your accounts: both rows are transfers, out of your totals."
            : "The other row for the same money is a transfer, so this one is counted only once."}
      </p>
    </Section>
  );
}
