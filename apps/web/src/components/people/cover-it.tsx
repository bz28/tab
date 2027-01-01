"use client";

import { useState } from "react";

import { Term } from "@/components/info-tip";
import { Money } from "@/components/money";
import { AmountInput } from "@/components/sheets/parts";
import { Button } from "@/components/ui/button";
import type { Change } from "@/lib/labels/changes";
import type { OpenShare } from "@/lib/labels/sheets";
import { ledgerErrorWords, owedBeforeTab, sentence } from "@/lib/labels/words";
import { centsInput, formatCents, parseCents } from "@/lib/money";

import { keyOf, ShareTicks, tickedOpen, useDrafted, type ShareKey } from "./share-ticks";

/** The facts "I covered it" reads off a person's page. */
export interface CoverFacts {
  person: string;
  name: string;
  /** What they owe you today, positive cents. */
  owesYou: number;
  /** Their open shares, oldest first (with what they owed before Tab, which can't be on you). */
  open: OpenShare[];
}

/** Only a purchase's share can be on you: what they owed before Tab has no purchase to count in your spend (`onMeFor`). */
export const onAPurchase = (s: OpenShare) => "rowId" in s.share;

/**
 * "I covered it": some or all of what they owe is on you. The amount starts at what they owe on purchases (or what
 * the shares you tick have open), and covers their oldest shares first, or the ones you ticked, in order: the same
 * list and the same spread as a payment another way. One Save is one change (`onMeFor`): an "On me" on each share it
 * reaches, one line in History, one Undo. The bar says what moves before you save.
 */
export function CoverIt({ facts, busy, run }: { facts: CoverFacts; busy: boolean; run: (change: Change, words: string) => Promise<unknown> }) {
  const first = facts.name.split(" ")[0] ?? facts.name;
  const drafted = useDrafted(facts.person);
  const saved = facts.open.filter(onAPurchase);
  const shares = [...saved, ...drafted.filter((d) => onAPurchase(d) && !saved.some((o) => keyOf(o.share) === keyOf(d.share)))];
  const beforeTab = facts.open.filter((s) => !onAPurchase(s)).reduce((sum, s) => sum + s.open, 0);
  const [picked, setPicked] = useState<ShareKey[]>([]);
  // The amount you typed; untouched (null), it's what the ticked shares have open, or all their purchases have open.
  const [typed, setTyped] = useState<string | null>(null);
  const [problem, setProblem] = useState("");
  const most = tickedOpen(picked, saved, saved.reduce((sum, s) => sum + s.open, 0));
  const amount = typed ?? (most > 0 ? centsInput(most) : "");
  const cents = parseCents(amount);
  const over = cents !== null && cents > most ? cents - most : 0;
  // Past what the shares have open: the write path's own words for it (`on-me-over`), said before you save.
  const overWords = over > 0 ? ledgerErrorWords({ code: "on-me-over", over, picked: picked.length > 0 }) : "";
  const before = sentence(owedBeforeTab(first));

  if (shares.length === 0) {
    return (
      <p className="text-muted-foreground">
        {beforeTab > 0
          ? `${first} only owes you ${owedBeforeTab(first)}, which has no purchase to count in your spend: it stays as it is.`
          : `${first} owes you nothing on a purchase right now, so there's nothing to cover.`}
      </p>
    );
  }

  const save = () => {
    if (cents === null || cents <= 0) return setProblem("Type how much you're covering");
    if (over > 0) return;
    void run({ kind: "onMeFor", person: facts.person, amount: cents, ...(picked.length ? { shares: picked } : {}) }, `You covered ${formatCents(cents)} for ${first}`);
  };

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <p className="text-caption text-muted-foreground">
        What you cover is <Term name="onMe" label="on you" />: {first} won&apos;t owe it, and it counts in <Term name="yourSpend" />.
      </p>
      <label className="flex items-center justify-between gap-3">
        Amount
        <AmountInput
          label="Amount you're covering"
          value={amount}
          invalid={over > 0}
          onChange={(text) => {
            setTyped(text);
            setProblem("");
          }}
        />
      </label>
      <ShareTicks
        first={first}
        does="covered"
        shares={shares}
        drafted={drafted}
        picked={picked}
        onPick={(next) => {
          setPicked(next);
          // A new pick starts the amount again at what the ticked shares have open.
          setTyped(null);
          setProblem("");
        }}
      />
      {beforeTab > 0 && (
        <p className="text-caption text-muted-foreground">
          {before} (<Money cents={beforeTab} />) stays: it has no purchase to count in your spend.
        </p>
      )}
      {problem && (
        <p role="alert" className="text-caption font-medium text-destructive">
          {problem}
        </p>
      )}
      <p data-testid="cover-footer" role={overWords ? "alert" : undefined} className="text-caption" aria-live="polite">
        {overWords ? (
          <span className="font-medium text-destructive">{overWords}</span>
        ) : cents !== null && cents > 0 ? (
          <>
            <Money cents={cents} className="font-semibold" /> moves into your spend · {first} owes you <Money cents={facts.owesYou - cents} className="font-semibold" /> after
          </>
        ) : problem ? null : (
          <span className="text-muted-foreground">Type how much you&apos;re covering</span>
        )}
      </p>
      <Button type="submit" disabled={busy}>
        Save
      </Button>
    </form>
  );
}
