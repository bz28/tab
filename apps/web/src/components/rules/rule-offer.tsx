"use client";

import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { countOf, formatCount } from "@/lib/counts";
import type { RulePreview, RuleSets } from "@/lib/labels/rules";
import * as actions from "@/lib/server/labels/actions";
import type { TabState } from "@/lib/labels/state";
import { cn } from "@/lib/utils";

import { ruleHref, setsSentence } from "@/lib/tab/rule-words";

import { RuleSwitch } from "./rule-switch";

/**
 * Screen 1: right after you change a payment's type or category, "Do this for every Kalshi payment?". How many past
 * payments it changes (the write path's own preview, over your whole history), Only <account>, and the two answers:
 * Every Kalshi payment (made at once, with Undo) or Just this one. See them opens the preview (screen 2).
 */
export function RuleOffer({
  state,
  rowId,
  accountId,
  sets,
  back,
  onMake,
  onJustThis,
  onNothing,
  notice,
}: {
  state: TabState;
  rowId: string;
  accountId: string | null;
  sets: RuleSets;
  /** Where the preview goes back to. */
  back: string;
  onMake: (input: { onlyAccount: boolean; replace: boolean; preview: RulePreview }) => void;
  onJustThis: () => void;
  /** No other payment would change: nothing to offer (it closes itself, and the screen's notice comes back). */
  onNothing: () => void;
  /** The change's own notice ("Saved · Undo"), shown at the top while the offer covers where it sits. */
  notice?: React.ReactNode;
}) {
  const [onlyAccount, setOnlyAccount] = useState(false);
  const [preview, setPreview] = useState<{ key: string; value: RulePreview | string } | null>(null);
  const key = JSON.stringify({ rowId, onlyAccount, sets });
  useEffect(() => {
    let live = true;
    actions.previewRule({ kind: "makeRule", rowId, onlyAccount, sets }).then(
      (r) => live && setPreview({ key, value: r.ok ? r.preview : r.error }),
      () => live && setPreview({ key, value: "Tab couldn't count them. Try again." }),
    );
    return () => {
      live = false;
    };
  }, [key, rowId, onlyAccount, sets]);
  const shown = preview?.key === key ? preview.value : null;
  // Offered only where it does something now: another payment with this payee that it would change. A rule for a
  // payee you've paid once is noise (you can make one the next time, from that payment).
  const others = shown !== null && typeof shown !== "string" ? shown.changes.filter((c) => c.rowId !== rowId).length : null;
  useEffect(() => {
    if (others === 0 && !onlyAccount) onNothing();
  }, [others, onlyAccount, onNothing]);
  const account = accountId ? state.accounts.find((a) => a.id === accountId) : undefined;
  const ready = shown !== null && typeof shown !== "string" ? shown : null;
  const payee = ready?.payee ?? "this payee";
  const past = ready?.changes.length ?? 0;

  if (shown === null && !preview) return null;
  if (others === 0 && !onlyAccount) return null;
  return (
    <section
      role="dialog"
      aria-modal="false"
      aria-labelledby="rule-offer-title"
      data-testid="rule-offer"
      className="fixed inset-x-0 bottom-[calc(var(--bottom-bars)+env(safe-area-inset-bottom))] z-40 mx-auto flex max-w-md flex-col gap-4 rounded-t-2xl border-t bg-card p-5 shadow-[0_-8px_24px_rgb(0_0_0/0.08)] motion-safe:animate-in motion-safe:slide-in-from-bottom-4 md:static md:z-auto md:mx-0 md:max-w-none md:rounded-2xl md:border md:shadow-none"
    >
      {notice}
      <div className="flex flex-col gap-1">
        <h2 id="rule-offer-title" className="text-title font-semibold">
          Do this for every {payee} payment?
        </h2>
        <p className="text-caption text-muted-foreground">{setsSentence(state, payee, sets)}</p>
      </div>

      <div className="flex flex-col gap-1 rounded-xl border bg-background px-4 py-3" aria-live="polite">
        {typeof shown === "string" ? (
          <p role="alert" className="text-caption text-destructive">
            {shown}
          </p>
        ) : (
          <>
            <div className="flex items-center justify-between gap-3">
              <span data-testid="rule-offer-count" className={cn("font-medium tabular-nums", !ready && "text-muted-foreground")}>
                {ready ? (past === 0 ? "No past payments change" : countOf(past, "past payment", "past payments")) : "Counting…"}
              </span>
              {ready && past > 0 && (
                <Link href={ruleHref(rowId, { onlyAccount, sets, back })} className="hit inline-flex items-center gap-0.5 text-caption font-medium text-link">
                  See them <ChevronRight className="size-3.5" aria-hidden />
                </Link>
              )}
            </div>
            <span className="text-caption text-muted-foreground">and every new {payee} payment from now on</span>
            {ready && ready.kept.length > 0 && (
              <span data-testid="rule-offer-kept" className="text-caption text-muted-foreground">
                {formatCount(ready.kept.length)} you changed yourself stay as they are
              </span>
            )}
          </>
        )}
      </div>

      {ready?.replaces && (
        <p data-testid="rule-offer-replaces" className="text-caption">
          This replaces your rule: {ready.replaces}.
        </p>
      )}

      {account && (
        <RuleSwitch checked={onlyAccount} onChange={setOnlyAccount}>
          Only {account.name}
          {account.mask && account.kind !== "venmo" ? ` ··${account.mask}` : ""}
        </RuleSwitch>
      )}

      <div className="flex flex-col gap-2">
        <Button size="lg" onClick={() => ready && onMake({ onlyAccount, replace: ready.replaces !== null, preview: ready })} aria-disabled={!ready || undefined}>
          {ready?.replaces ? "Replace the rule" : `Every ${payee} payment`}
        </Button>
        <Button size="lg" variant="outline" onClick={onJustThis}>
          Just this one
        </Button>
      </div>
    </section>
  );
}
