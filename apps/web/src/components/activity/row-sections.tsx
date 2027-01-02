"use client";

import { ChevronRight, Split } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

import { Avatar } from "@/components/avatar";
import { CategoryDot } from "@/components/category-dot";
import { Term } from "@/components/info-tip";
import { Money } from "@/components/money";
import { RowBadge } from "@/components/row-badge";
import { SaveNotice, type Notice } from "@/components/sheets/use-change";
import { Button } from "@/components/ui/button";
import { Unlink } from "@/components/links/unlink";
import { madeShare, ME, owedOn, refPerson, refundedOn, refundsOf, settledBy, type ShareRef } from "@tab/ledger";
import type { Change } from "@/lib/labels/changes";
import { settlementKey } from "@/lib/labels/state";
import { formatCents } from "@/lib/money";
import { keepAsIncome } from "@/lib/labels/waiting-words";
import { rowLinks } from "@/lib/labels/sheets";
import type { TabView } from "@/lib/tab/screen";
import type { SavedResult, TabStore } from "@/lib/tab/store";
import { linkOffer, personName, rowById, shortAccountLabel, type RowView } from "@/lib/tab/views";
import { formatDay } from "@/lib/dates";
import { owedBeforeTabLabel, sameMoneyWords } from "@/lib/labels/words";
import { useThisYear } from "@/lib/tab/today";
import { linkHref } from "@/lib/tab/review";
import { cn } from "@/lib/utils";

/** A section of the row screen: a small caption title, an optional action on the right. */
export function Section({ title, id, children, action }: { title: React.ReactNode; id?: string; children: React.ReactNode; action?: React.ReactNode }) {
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

export type RowChange = (change: Change) => Promise<SavedResult>;

/**
 * Every edit on the row screen goes through here, so each one says the same
 * thing: "Saved", with Undo for 5 seconds (DESIGN.md's notice), or what went
 * wrong, until the next edit.
 */
export function useRowNotice(store: TabStore, initial: Notice | null = null) {
  const [notice, setNotice] = useState<RowNoticeState | null>(initial);
  useEffect(() => {
    if (!notice || notice.error) return;
    const timer = setTimeout(() => setNotice(null), 5000);
    return () => clearTimeout(timer);
  }, [notice]);
  const change: RowChange = async (c) => {
    const result = await store.change(c);
    setNotice(result.ok ? { text: "Saved", ...(result.entry ? { undo: result.entry.id } : {}) } : { text: result.error, error: true });
    return result;
  };
  /** Undo: the history entry it names, or the notice's own way back (a Save of an answer, a Discard). */
  const undo = async (entryId: string) => {
    const result = notice?.undoWith ? await notice.undoWith() : await store.undo(entryId);
    setNotice(result.ok ? { text: "Undone" } : { text: result.error, error: true });
    return result;
  };
  /** Says something that isn't a change on this screen (an answer saved or discarded), with its own Undo. */
  const say = (text: string, undoWith?: UndoWith) => setNotice({ text, ...(undoWith ? { undo: "own", undoWith } : {}) });
  const fail = (text: string) => setNotice({ text, error: true });
  return { notice, change, undo, say, fail };
}

type UndoWith = () => Promise<{ ok: true } | { ok: false; error: string }>;
type RowNoticeState = Notice & { undoWith?: UndoWith };

/** Everything a row's notice does: what a panel beside Activity's list keeps for the row it shows. */
export type RowNotices = ReturnType<typeof useRowNotice>;

/** The row screen's notice: above the phone's tab bar, the same one the sheets show. */
export function RowNotice({ notice, onUndo }: { notice: Notice | null; onUndo: (entryId: string) => void }) {
  return (
    <div data-testid="row-notice" className={cn("fixed inset-x-4 bottom-[calc(var(--bottom-bars)+1.5rem+env(safe-area-inset-bottom))] z-40 mx-auto max-w-md shadow-lg md:bottom-6", !notice && "pointer-events-none shadow-none")}>
      <SaveNotice notice={notice} onUndo={onUndo} />
    </div>
  );
}

/**
 * What a share says under the person's name, from how it was settled
 * (`settledBy`): paid back and on me are never mixed up, whatever order the
 * changes or undos came in. "Paid back $20.00 · owes $20.00", "$20.00 on me".
 */
export function shareStatus(owed: number, settled: { paidBack: number; onMe: number }): React.ReactNode {
  const open = owed - settled.paidBack - settled.onMe;
  const parts: React.ReactNode[] = [];
  if (settled.paidBack > 0) parts.push(open <= 0 && settled.onMe === 0 ? "Paid back" : <>Paid back <Money cents={settled.paidBack} /></>);
  if (settled.onMe > 0) parts.push(<><Money cents={settled.onMe} /> <Term name="onMe" label="on me" /></>);
  if (open > 0) parts.push(parts.length ? <>owes <Money cents={open} /></> : <>Owes <Money cents={open} /></>);
  return parts.map((p, i) => (
    <span key={i}>
      {i > 0 && " · "}
      {p}
    </span>
  ));
}

/**
 * Who a purchase was for: each share, what it says now (paid back, on me,
 * still owed, and the refund it lost), and how an open one ends, in reach:
 * Paid in cash and On me save at once (with Undo); Link opens their share.
 */
export function SharesSection({ view, tab, onChange, back: backTo }: { view: RowView; tab: TabView; onChange: RowChange; back?: string }) {
  const thisYear = useThisYear();
  const state = tab.state;
  const { labels, row } = view;
  if (labels.type !== "Spending" && labels.type !== "Refund") return null;
  const here = `/activity/${encodeURIComponent(row.id)}`;
  // Where a sheet opened from here goes back to: the row's own screen, or Activity's list when the row sits beside it.
  const back = `?back=${encodeURIComponent(backTo ?? here)}`;
  // A refund is split the way its charge is: Split opens the charge's.
  const splitOf = labels.refundOf ?? row.id;
  const refunds = labels.type === "Spending" ? refundsOf(state.ledger, row.id) : [];
  // The payments linked to each share: what paid it back, each with Unlink.
  // Only what counts, the one definition Links uses (`rowLinks`): a payback through a row the bank dropped is its flag.
  const { toThis } = rowLinks(state, row.id);
  const paidBy = (person: string) => toThis.filter((s) => "rowId" in s.share && s.share.person === person);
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
      {refunds.map((r) => {
        const refund = rowById(tab, r.id);
        return (
          <p key={r.id} data-testid="refunded" className="text-caption text-muted-foreground">
            Refunded <Money cents={r.amount} /> ·{" "}
            <Link href={`/activity/${encodeURIComponent(r.id)}`} className="hit font-medium text-link">
              {r.name}
            </Link>
            {refund && `, ${formatDay(refund.date, thisYear, { weekday: true })}`}. Each share below is less its part of it.
          </p>
        );
      })}
      <ul className="divide-y border-y">
        {labels.shares.map((share) => {
          const ref: ShareRef = { rowId: row.id, person: share.person };
          const me = share.person === ME;
          const name = personName(state, share.person);
          const owed = owedOn(state.ledger, ref);
          const settled = settledBy(state.ledger, ref);
          const open = owed - settled.paidBack - settled.onMe;
          const refunded = labels.type === "Spending" ? refundedOn(state.ledger, ref) : 0;
          const settle = !me && open > 0 && labels.type === "Spending";
          const shareHref = `${here}/share/${encodeURIComponent(share.person)}${back}`;
          return (
            <li key={share.person} data-testid="share" data-person={share.person} className="flex flex-col gap-2 py-3">
              <div className="flex items-center gap-3">
                <Avatar name={name} me={me} size="sm" />
                <span className="flex min-w-0 flex-1 flex-col">
                  {!me && owed > 0 && labels.type === "Spending" ? (
                    <Link href={shareHref} className="hit flex min-w-0 items-center gap-0.5 font-medium">
                      <span className="truncate">{name}</span>
                      <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                    </Link>
                  ) : (
                    <span className="truncate font-medium">{name}</span>
                  )}
                  {refunded > 0 ? (
                    <span data-testid="share-refund" className="text-caption text-muted-foreground">
                      <Money cents={Math.abs(share.amount)} /> − <Money cents={refunded} /> refund ={" "}
                      {me ? (
                        <>
                          <Money cents={Math.abs(share.amount) - refunded} /> <Term name="yourSpend" label="your spend" />
                        </>
                      ) : open > 0 && settled.paidBack === 0 && settled.onMe === 0 ? (
                        <>
                          owes <Money cents={owed} />
                        </>
                      ) : (
                        <>
                          <Money cents={owed} />
                          {owed > 0 && <> · {shareStatus(owed, settled)}</>}
                        </>
                      )}
                    </span>
                  ) : (
                    !me &&
                    owed > 0 && (
                      <span data-testid="share-status" className={cn("text-caption", open <= 0 && settled.onMe === 0 ? "text-positive" : "text-muted-foreground")}>
                        {shareStatus(owed, settled)}
                      </span>
                    )
                  )}
                </span>
                <Money cents={Math.abs(share.amount)} className="font-medium" />
              </div>
              {paidBy(share.person).map((s) => {
                const fromView = rowById(tab, s.paymentRowId);
                const made = madeShare(state.ledger, s.paymentRowId, ref);
                return (
                  <div key={settlementKey(s)} data-testid="paid-back-by" className="flex flex-wrap items-center gap-x-3 pl-11">
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="text-caption text-muted-foreground">Paid back by</span>
                      {fromView ? (
                        <>
                          {/* The payment on one line (a long name truncates), its day on its own, so the day is never cut off. */}
                          <Link href={`/activity/${encodeURIComponent(fromView.row.id)}`} className="hit block min-w-0 text-caption font-medium text-link">
                            <span className="block truncate">
                              {fromView.row.name} · {shortAccountLabel(fromView)}
                            </span>
                          </Link>
                          <span data-testid="paid-back-day" className="text-caption whitespace-nowrap text-muted-foreground">
                            {formatDay(fromView.date, thisYear, { weekday: true })}
                          </span>
                        </>
                      ) : (
                        <span className="truncate text-caption">A payment</span>
                      )}
                    </span>
                    <Money cents={s.amount} className="text-caption font-medium text-positive" />
                    <Unlink paymentRowId={s.paymentRowId} share={ref} made={made} who={name} purchase={row.name} amount={formatCents(s.amount)} save={(c) => onChange(c)} />
                  </div>
                );
              })}
              {settle && (
                <div className="flex flex-wrap gap-2 pl-11">
                  <Button variant="secondary" size="sm" onClick={() => void onChange({ kind: "paidInCash", share: ref })} aria-label={`${name} paid you in cash`}>
                    Paid in cash
                  </Button>
                  <Button variant="secondary" size="sm" onClick={() => void onChange({ kind: "onMe", share: ref })} aria-label={`Put ${name}'s share on you`}>
                    On me
                  </Button>
                  <Button asChild variant="ghost" size="sm" className="text-link">
                    <Link href={shareHref}>Link a payment</Link>
                  </Button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

/**
 * Money in: "Linked to", each link a line of its own (the purchase, whose share, how much) with Unlink right there,
 * and what isn't linked yet. A purchase shows what paid each share back on the share itself (`SharesSection`).
 * Paid in cash and on me aren't links: they show on the share.
 */
export function LinksSection({ view, tab, onChange, back }: { view: RowView; tab: TabView; onChange: RowChange; back?: string }) {
  const state = tab.state;
  const { row } = view;
  // Only what counts is listed, as "$X left" below counts it; a link through a row the bank dropped is a flag (`rowLinks`).
  const { fromThis, dropped } = rowLinks(state, row.id);
  // "$X left" is on money in that's still a payback (not set to Income).
  const left = view.labels.type === "Payback" && !view.labels.restIsIncome ? (view.left ?? 0) : 0;
  // Money in that can pay shares back (not a transfer or a refund) opens the Link sheet.
  const offer = linkOffer(view);
  const linkable = offer.linkable;
  const here = `/activity/${encodeURIComponent(row.id)}`;
  // Money in whose To review card is its payback card opens that card, where answers compose (`linkHref`); a tie, a
  // pending pick or a row out of To review opens the Link sheet.
  const linkTo = linkHref(tab, row.id, back ?? here);
  // A purchase lists what paid each share back on the share (`SharesSection`); here only the flags for what the bank dropped.
  if ((row.amount <= 0 && dropped.length === 0) || (fromThis.length === 0 && dropped.length === 0 && left <= 0 && !linkable)) return null;
  const linkButton = linkable ? (
    <Button asChild variant="ghost" size="sm" className="-mr-2 h-8 text-link">
      <Link href={linkTo}>Link</Link>
    </Button>
  ) : undefined;
  return (
    <Section id="linked-to" title={<Term name="link" label={row.amount > 0 ? "Linked to" : "Links"} />} action={linkButton}>
      {dropped.map((flag) => (
        <p key={flag.key} role="note" data-testid="dropped-link" className="rounded-xl bg-attention-soft p-3 text-caption text-attention">
          {flag.words}.{" "}
          {flag.relink && (
            <Link href={flag.relink} className="hit font-semibold text-link">
              Relink it
            </Link>
          )}
        </p>
      ))}
      {row.amount <= 0 ? null : fromThis.length === 0 && left <= 0 ? (
        <p className="text-caption text-muted-foreground">Nothing linked yet.</p>
      ) : (
        <ul className="divide-y border-y">
          {fromThis.map((s) => {
            const target = "rowId" in s.share ? rowById(tab, s.share.rowId)?.row : undefined;
            const person = personName(state, refPerson(state.ledger, s.share) ?? "");
            const what = target?.name ?? owedBeforeTabLabel(person);
            return (
              <li key={settlementKey(s)} data-testid="linked-to" className="flex flex-wrap items-center gap-x-3 py-3">
                <span className="flex min-w-0 flex-1 flex-col">
                  {target ? (
                    <Link href={`/activity/${encodeURIComponent(target.id)}`} className="hit block min-w-0 font-medium text-link">
                      <span className="block truncate">{target.name}</span>
                    </Link>
                  ) : (
                    <span className="truncate font-medium">{what}</span>
                  )}
                  <span className="truncate text-caption text-muted-foreground">{person}&apos;s share</span>
                </span>
                <Money cents={s.amount} className="font-medium" />
                <Unlink
                  paymentRowId={row.id}
                  share={s.share}
                  made={madeShare(state.ledger, row.id, s.share)}
                  who={person}
                  purchase={what}
                  amount={formatCents(s.amount)}
                  save={(c) => onChange(c)}
                />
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
                  // Above the ⓘ term's taller tap area just over it, so each tap lands on what it shows.
                  <span className="relative z-[1] flex flex-wrap gap-x-4 gap-y-1">
                    <Link href={linkTo} className="hit text-caption text-link">
                      Link it to what someone owes
                    </Link>
                    {/* The other way to close it: the rest counts as income, its links stay (Undo is in History). */}
                    <button
                      type="button"
                      data-testid="keep-as-income"
                      onClick={() => void onChange(keepAsIncome(row, left))}
                      className="hit text-left text-caption font-medium text-link outline-none focus-visible:ring-[3px] focus-visible:ring-ring"
                    >
                      Keep {formatCents(left, row.currency)} as income
                    </button>
                  </span>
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

/**
 * Same money: a paired row shows the row it's paired with, and Unpair ("Not
 * the same money", with Undo). A transfer that isn't paired can be paired by
 * hand: Same money as… opens a plain list of rows of the same amount.
 */
export function PairSection({ view, tab, query, onChange, back }: { view: RowView; tab: TabView; query: string; onChange: RowChange; back?: string }) {
  const thisYear = useThisYear();
  const { row } = view;
  const otherView = view.pairedWith ? rowById(tab, view.pairedWith) : undefined;
  const other = otherView?.row;
  if (!other) {
    if (view.labels.type !== "Transfer" || row.removed) return null;
    const here = `/activity/${encodeURIComponent(row.id)}`;
    return (
      <Section title="Same money">
        <p className="text-caption text-muted-foreground">
          If this is the other side of a payment on another of your accounts (the card payment for this, say), pair them so the money counts once.
        </p>
        <Button asChild variant="outline" className="w-fit">
          <Link href={`${here}/pair?back=${encodeURIComponent(back ?? here)}`}>Same money as…</Link>
        </Button>
      </Section>
    );
  }
  const hiddenRowId = view.hidden ? row.id : other.id;
  return (
    <Section title="Same money">
      <Link
        href={`/activity/${encodeURIComponent(other.id)}${query ? `?${query}` : ""}`}
        className="flex items-center justify-between gap-3 rounded-2xl border bg-card px-4 py-3 transition-colors hover:bg-accent"
      >
        <span className="flex min-w-0 flex-col">
          <span className="truncate font-medium">{other.name}</span>
          <span className="flex items-center gap-1.5 text-caption text-muted-foreground">
            {shortAccountLabel(otherView)} · {formatDay(otherView.date, thisYear, { weekday: true })}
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
        {view.hidden && view.sameAs
          ? `${sameMoneyWords(view.sameAs).long}. This one is kept, but out of your totals.`
          : view.labels.type === "Transfer"
            ? "Money moved between your accounts: both are transfers, out of your totals."
            : "The other payment for the same money is a transfer, so this one is counted only once."}
      </p>
      <Button variant="outline" className="w-fit" onClick={() => void onChange({ kind: "unpair", hiddenRowId })}>
        Not the same money: unpair
      </Button>
    </Section>
  );
}
