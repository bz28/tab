/** Payee rules in words, and the preview's address: pure, for the server's pages and the browser's screens alike. */
import { RULE_TYPES, type RowType } from "@tab/ledger";

import { countOf } from "@/lib/counts";
import { categoryName } from "@/lib/labels/plan-parts";
import type { RuleOn, RulePreview, RuleSets } from "@/lib/labels/rules";
import type { TabState } from "@/lib/labels/state";

/** What each type means, said after "Kalshi payments become Transfer:". */
const TYPE_MEANS: Record<RowType, string> = {
  Spending: "they count toward your spend",
  Income: "money you earned, not in your spend",
  Transfer: "money moving between your accounts, not spending or income",
  Payback: "money in that pays back shares",
  Refund: "money back from a purchase",
};

/** What a rule would do to its payments, in a sentence: "Kalshi payments become Transfer: money moving between …". */
export function setsSentence(state: TabState, payee: string, sets: RuleSets): string {
  const category = sets.category ? categoryName(state, sets.category.id) : null;
  if (sets.type && category) return `${payee} payments become ${sets.type}, in ${category}.`;
  if (sets.type) return `${payee} payments become ${sets.type}: ${TYPE_MEANS[sets.type]}.`;
  return category === "No category" ? `${payee} payments go in no category.` : `${payee} payments go in ${category}.`;
}

/** A payment's history line for the rule that answers it: "Type set to Transfer by your Kalshi rule". */
export function ruleSetWords(rule: RuleOn): string {
  const what = rule.sets === "both" ? "Type and category" : rule.sets === "type" ? "Type" : "Category";
  return `${what} set to ${rule.to} by your ${rule.payee} rule`;
}

/**
 * What a payment's rule note says about To review: a payment a rule answers skips it, unless something else still
 * waits on it there (money left to link, a match to pick); one from before your start date never was in it.
 */
export function ruleNoteWords(view: { toReview: boolean; row: { beforeTab: boolean } }): string {
  if (view.toReview) return "Answered by your rule. Something else still waits on it in To review.";
  return view.row.beforeTab ? "Answered by your rule." : "Answered by your rule, so it skipped To review.";
}

/** The notice once a rule is made: "Rule made · 14 Kalshi payments are now Transfers". */
export function madeWords(state: TabState, preview: RulePreview, sets: RuleSets): string {
  const n = preview.changes.length;
  if (n === 0) return `Rule made · new ${preview.payee} payments follow it`;
  const which = countOf(n, `${preview.payee} payment is`, `${preview.payee} payments are`);
  if (sets.type) return `Rule made · ${which} now ${n === 1 ? sets.type : plural(sets.type)}`;
  return `Rule made · ${which} now in ${categoryName(state, sets.category?.id ?? null)}`;
}

const plural = (type: RowType) => (type === "Spending" ? "Spending" : type === "Income" ? "Income" : `${type}s`);

/** The preview's address (screen 2): the payment it's made from, and what the rule sets. */
export function ruleHref(rowId: string, { onlyAccount, sets, back }: { onlyAccount: boolean; sets: RuleSets; back?: string }): string {
  const q = new URLSearchParams();
  if (onlyAccount) q.set("only", "1");
  if (sets.type) q.set("type", sets.type);
  if (sets.category) q.set("category", sets.category.id ?? "none");
  if (back) q.set("back", back);
  return `/activity/${encodeURIComponent(rowId)}/rule?${q.toString()}`;
}

/** What the preview's address asks for, checked for shape; anything else is no rule at all. */
export function setsFrom(params: { type?: string | string[] | undefined; category?: string | string[] | undefined }): RuleSets | null {
  const type = typeof params.type === "string" ? (RULE_TYPES.find((t) => t === params.type) ?? null) : null;
  const category = typeof params.category === "string" && params.category.length <= 64 ? { id: params.category === "none" ? null : params.category } : null;
  if (typeof params.type === "string" && !type) return null;
  return type || category ? { type, category } : null;
}
