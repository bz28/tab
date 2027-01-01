"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

import { AddedRowSection, RowGone } from "@/components/activity/added-row-section";
import { CategoryPicker } from "@/components/activity/category-picker";
import { PendingPickCard } from "@/components/activity/pending-pick-card";
import { RowDraft } from "@/components/activity/row-draft";
import { SaveNotice } from "@/components/sheets/use-change";
import { LinksSection, PairSection, RowNotice, Section, SharesSection, useRowNotice, type RowNotices } from "@/components/activity/row-sections";
import { PairCheckCard } from "@/components/activity/pair-check-card";
import { TieCard } from "@/components/activity/tie-card";
import { LinksOff, typeEffects } from "@/components/links/links-off";
import { HistoryList } from "@/components/history-list";
import { RuleNote } from "@/components/rules/rule-note";
import { RuleOffer } from "@/components/rules/rule-offer";
import { madeWords, ruleSetWords } from "@/lib/tab/rule-words";
import type { RuleSets } from "@/lib/labels/rules";
import { Term } from "@/components/info-tip";
import { MerchantTile } from "@/components/avatar";
import { HeroMoney, Money } from "@/components/money";
import { PageHeader } from "@/components/page-header";
import { RowBadge } from "@/components/row-badge";
import { inputClass } from "@/components/sheet";
import { Button } from "@/components/ui/button";
import { payeeOf, samePayee, type RowType } from "@tab/ledger";
import { UNREVIEWED_COUNTS } from "@/lib/labels/words";
import { pairBreaks } from "@/lib/labels/retype";
import { useTabStore, useTabView } from "@/lib/tab/store";
import { accountLabel, badgesOf, categoryName, isSaid, rowBack, rowById, SAID, typesFor, withoutNotice, type Said } from "@/lib/tab/views";
import { formatDay } from "@/lib/dates";
import { useThisYear } from "@/lib/tab/today";
import { cn } from "@/lib/utils";

function typeEffect(type: RowType, category: string | null, added: boolean): string {
  // A row you added counts in no spend total (option A): what it does is say who owes you.
  if (added) {
    if (type === "Spending") return "A purchase you added. Split it to say who owes you what.";
    if (type === "Income") return "Money you got. It counts as income.";
    return "Money in that pays back shares. Never counted as spend or income on its own.";
  }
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

/**
 * Beside Activity's list on a laptop: the row's own screen (`href`, Open), the panel's notice (it outlives the
 * row it's about, so an edit that takes the row out of the list or to its next version still says Saved, with
 * Undo), and where a row you added went (`onMoved`: the panel follows it, as the row's screen does).
 */
export interface Embedded {
  href: string;
  notice: RowNotices;
  onMoved: (rowId: string, entryId: string, said: Said) => void;
}

/**
 * One row: its type, category, note, shares, links and history, all editable here. Every edit says "Saved",
 * with Undo. `embedded`: beside Activity's list on a laptop, under a heading of its own with Open (its own
 * screen); the sheets it opens go back to the list.
 */
export function RowDetail({ rowId, embedded }: { rowId: string; embedded?: Embedded }) {
  const thisYear = useThisYear();
  const tab = useTabView();
  const state = tab.state;
  const store = useTabStore();
  const router = useRouter();
  const params = useSearchParams();
  // Opened on a change just saved to a row you added (Add, or an edit's next version): say so, with Undo.
  const done = params.get("done");
  const said = params.get("said");
  const own = useRowNotice(store, !embedded && done && isSaid(said) ? { text: SAID[said], undo: done } : null);
  const { notice, change, undo, say, fail } = embedded?.notice ?? own;
  // The list's filters, without the one-time notice.
  const listQuery = withoutNotice(params);
  useEffect(() => {
    // The one-time notice comes off the address in the browser's history alone (Next keeps its router in step): a
    // router.replace would render the screen on the server again, and a render that started before an Undo here and
    // landed after it would show the screen as it was before the Undo.
    if (done && !embedded) window.history.replaceState(null, "", `/activity/${encodeURIComponent(rowId)}${listQuery ? `?${listQuery}` : ""}`);
  }, [done, embedded, listQuery, rowId]);
  // A type that would take a paired row out of its pair waits here until you say to unpair it.
  const [unpairFor, setUnpairFor] = useState<RowType | null>(null);
  // A type that takes a payback's links off says what happens to them first (`LinksOff`).
  const [retypeFor, setRetypeFor] = useState<RowType | null>(null);
  // Right after a type or category change: "Do this for every Kalshi payment?" (a payee rule), for that change.
  const [offer, setOffer] = useState<RuleSets | null>(null);
  // Back to where it was opened from: To review's card ("More options for this payment"), else Activity's list.
  const back = rowBack(listQuery);
  const backHref = back.href;
  const view = rowById(tab, rowId);

  // Not here: a row you added that moved to another version (an edit, an Undo) opens there; one deleted says so, with Undo.
  if (!view) return <RowGone rowId={rowId} backHref={backHref} listQuery={listQuery} {...(embedded ? { onMoved: embedded.onMoved } : {})} />;

  const { labels, row } = view;
  const here = `/activity/${encodeURIComponent(row.id)}`;
  // Where the sheets this opens go back to: this screen, or beside the list, the list.
  const sheetBack = embedded ? backHref : here;
  const refundHref = `${here}/refund?back=${encodeURIComponent(sheetBack)}`;
  const pairedWith = view.pairedWith ? rowById(tab, view.pairedWith) : undefined;
  // A type or category you set here, offered for every payment with this payee, unless a rule already sets exactly that.
  const payee = payeeOf(row);
  const offerRule = (sets: RuleSets) => {
    if (!payee) return;
    const already = (state.ledger.rules ?? []).some(
      (r) => samePayee(r.payee, payee) && r.accountId === null && (r.type ?? null) === sets.type && (r.categoryId === undefined ? null : { id: r.categoryId })?.id === sets.category?.id,
    );
    if (!already) setOffer(sets);
  };
  const changeThen = (c: Parameters<typeof change>[0], sets: RuleSets) => {
    setOffer(null);
    void change(c).then((r) => r.ok && r.entry && offerRule(sets));
  };
  const pickType = (type: RowType) => {
    setUnpairFor(null);
    setRetypeFor(null);
    if (type === labels.type && type !== "Refund") return;
    // A type its pair can't keep asks first, the write path's own rule (Refund too).
    if (pairBreaks(state, row.id, type)) return setUnpairFor(type);
    // A type that takes something away (shares that go, paybacks that come loose, a payment's links) says what, first:
    // worked out by the write path's own planner, so it's exactly what saving does.
    if (typeEffects(tab, row.id, type)) return setRetypeFor(type);
    // A refund is a refund of a charge: pick which one (picking it again changes the charge).
    if (type === "Refund") return router.push(refundHref);
    changeThen({ kind: "setType", rowId: row.id, type }, { type, category: null });
  };
  const unpairing = unpairFor ? pairBreaks(state, row.id, unpairFor) : null;
  const hasCategory = labels.type !== "Transfer" && labels.type !== "Payback";
  const refundOf = labels.refundOf ? rowById(tab, labels.refundOf) : undefined;
  const draft = tab.drafts.find((d) => d.rowId === row.id && d.status !== "dropped");

  return (
    <div className="flex flex-col gap-6">
      {embedded ? (
        <header className="flex items-center gap-3">
          <MerchantTile name={row.name} logoUrl={row.logoUrl} />
          <h2 className="min-w-0 flex-1 truncate text-title font-semibold">{row.name}</h2>
          <Button asChild variant="ghost" size="sm">
            <Link href={embedded.href}>Open</Link>
          </Button>
        </header>
      ) : (
        <PageHeader title={row.name} back={{ href: backHref, label: back.label }} leading={<MerchantTile name={row.name} logoUrl={row.logoUrl} size="lg" />} />
      )}

      <div className="-mt-2 flex flex-col gap-2">
        <HeroMoney cents={row.amount} currency={row.currency} signed colorIn className={embedded ? "text-[3rem]" : "text-[4rem]"} />
        {row.venmoNote && <p data-testid="venmo-note" className="text-muted-foreground">“{row.venmoNote}”</p>}
        <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-caption text-muted-foreground">
          {view.knownAs && (
            <>
              <span data-testid="known-as">
                {row.party} is <span className="font-medium text-foreground">{view.knownAs}</span>
              </span>
              <span aria-hidden>·</span>
            </>
          )}
          <span>{accountLabel(view)}</span>
          <span aria-hidden>·</span>
          <span>{formatDay(view.date, thisYear, { weekday: true })}</span>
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
          From before {formatDay(state.startDate, thisYear)}, when Tab starts for you (a week before you connected), as the bank labeled it. You
          can still change it.
        </p>
      )}

      {view.tie && <TieCard rowId={row.id} />}
      {view.pendingPick && <PendingPickCard rowId={row.id} />}
      {view.pairCheck && <PairCheckCard rowId={row.id} onChange={change} />}

      {/* Your answer from To review, not saved yet: said here, with Save and Discard, instead of "until you say". */}
      {draft && <RowDraft tab={tab} store={store} draft={draft} say={say} fail={fail} />}

      {!draft && view.toReview && !view.tie && !view.pendingPick && !view.pairCheck && (
        <div className="flex items-center justify-between gap-3 rounded-2xl bg-attention-soft/70 p-4">
          <p className="text-caption">
            <span className="font-medium">In <Term name="toReview" />.</span>{" "}
            {row.amount > 0
              ? "Waiting for you to say what this is."
              : UNREVIEWED_COUNTS}
          </p>
          <Button asChild>
            <Link href={`/review?row=${encodeURIComponent(row.id)}`}>Review it</Link>
          </Button>
        </div>
      )}

      {view.rule && <RuleNote view={view} back={embedded ? backHref : here} onChange={change} />}

      <Section title="Type">
        <div role="radiogroup" aria-label="Type" className="flex flex-wrap gap-2">
          {typesFor(row).map((type) => (
            <button
              key={type}
              type="button"
              role="radio"
              aria-checked={labels.type === type}
              onClick={() => pickType(type)}
              className={cn(
                "tap press h-10 rounded-full px-4 text-caption font-medium outline-none focus-visible:ring-[3px] focus-visible:ring-ring",
                labels.type === type ? "bg-primary text-primary-foreground" : "bg-secondary text-secondary-foreground hover:bg-accent",
              )}
            >
              {type}
            </button>
          ))}
        </div>
        {view.rule && (
          <p data-testid="rule-yours" className="text-caption text-muted-foreground">
            Change it here and it&apos;s yours: the rule leaves this payment alone from then on.
          </p>
        )}
        {retypeFor ? (
          <LinksOff
            tab={tab}
            rowId={row.id}
            type={retypeFor}
            onPick={(takeShares) => {
              setRetypeFor(null);
              // A refund goes on to pick its charge, carrying the answer; any other type saves here, in one change.
              if (retypeFor === "Refund") router.push(`${refundHref}${takeShares ? "&take=shares" : ""}`);
              else changeThen({ kind: "setType", rowId: row.id, type: retypeFor, ...(takeShares ? { takeShares: true } : {}) }, { type: retypeFor, category: null });
            }}
            onCancel={() => setRetypeFor(null)}
          />
        ) : unpairFor && unpairing && pairedWith ? (
          <div role="group" aria-label="Unpair to change the type" data-testid="unpair-to-retype" className="flex flex-col gap-3 rounded-2xl border bg-card p-4">
            <p>
              This is paired with <span className="font-medium">{pairedWith.row.name}</span> as the same money, so it&apos;s a transfer. Making it{" "}
              {unpairFor === "Refund" ? "a refund" : unpairFor} unpairs them: both count on their own again.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                onClick={() => {
                  setUnpairFor(null);
                  // A refund is picked with its charge: unpair, then pick it.
                  if (unpairFor === "Refund") {
                    void change({ kind: "unpair", hiddenRowId: unpairing.hidden }).then((r) => r.ok && router.push(refundHref));
                  } else changeThen({ kind: "setType", rowId: row.id, type: unpairFor, unpair: true }, { type: unpairFor, category: null });
                }}
              >
                {unpairFor === "Refund" ? "Unpair and pick the charge" : `Unpair and make it ${unpairFor}`}
              </Button>
              <Button variant="ghost" onClick={() => setUnpairFor(null)}>
                Keep it paired
              </Button>
            </div>
          </div>
        ) : labels.type === "Refund" && refundOf ? (
          <p data-testid="refund-of" className="text-caption text-muted-foreground">
            Money back from{" "}
            <Link href={`/activity/${encodeURIComponent(refundOf.row.id)}`} className="hit font-medium text-link">
              {refundOf.row.name}
            </Link>{" "}
            (<Money cents={refundOf.row.amount} signed />, {formatDay(refundOf.date, thisYear, { weekday: true })}). It lowers what that cost, and each share of it.{" "}
            <Link href={refundHref} className="hit font-medium text-link">
              Change the charge
            </Link>
          </p>
        ) : (
          <p className="text-caption text-muted-foreground">{typeEffect(labels.type, labels.categoryId ? categoryName(state, labels.categoryId) : null, !!row.added)}</p>
        )}
      </Section>

      {hasCategory && (
        <Section title="Category">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <CategoryPicker value={labels.categoryId} suggested={tab.likely[row.id] ?? []} onPick={(categoryId) => changeThen({ kind: "setCategory", rowId: row.id, categoryId }, { type: null, category: { id: categoryId } })} />
            {/* A row you added has no bank behind it to guess. */}
            {!row.added && (
              <span className="text-caption text-muted-foreground">
                {view.bankGuess ? <>The bank says: {view.bankGuess}</> : "The bank gave no category"}
              </span>
            )}
          </div>
        </Section>
      )}

      {/* Under what you just changed: a sheet over the phone's bottom bar, in the page on a laptop. */}
      {offer && (
        <RuleOffer
          key={JSON.stringify(offer)}
          state={state}
          rowId={row.id}
          accountId={row.accountId}
          sets={offer}
          // The change's own "Saved · Undo" stays in reach: at the top of the offer, where the screen's notice would sit.
          notice={embedded ? null : <div data-testid="row-notice"><SaveNotice notice={notice} onUndo={(id) => void undo(id)} /></div>}
          back={embedded ? backHref : here}
          onJustThis={() => setOffer(null)}
          onNothing={() => setOffer(null)}
          onMake={({ onlyAccount, replace, preview }) => {
            setOffer(null);
            void store.change({ kind: "makeRule", rowId: row.id, onlyAccount, sets: offer, ...(replace ? { replace: true } : {}) }).then((r) => {
              if (!r.ok) return fail(r.error);
              const entryId = r.entry?.id;
              say(madeWords(state, preview, offer), entryId ? () => store.undo(entryId) : undefined);
            });
          }}
        />
      )}

      <Section title="Note">
        <NoteField key={`${row.id}:${view.note ?? ""}`} initial={view.note ?? ""} onSave={(note) => void change({ kind: "setNote", rowId: row.id, note })} />
      </Section>

      <AddedRowSection view={view} onChange={change} />

      <SharesSection view={view} tab={tab} onChange={change} back={sheetBack} />

      <LinksSection view={view} tab={tab} onChange={change} back={sheetBack} />

      <PairSection view={view} tab={tab} query={params.toString()} onChange={change} back={sheetBack} />

      <Section title="History">
        {view.rule && (
          <p data-testid="rule-history" className="text-caption text-muted-foreground">
            {ruleSetWords(view.rule)}
          </p>
        )}
        <HistoryList
          rowId={row.id}
          empty={row.added ? "Nothing changed since you added it." : view.rule ? "Nothing you changed yourself yet." : "Nothing changed yet. It's as the bank sent it."}
        />
      </Section>

      {/* Beside the list, the panel shows the notice: it stays when the row leaves the list or moves on. */}
      {!embedded && !offer && <RowNotice notice={notice} onUndo={(id) => void undo(id)} />}

    </div>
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

