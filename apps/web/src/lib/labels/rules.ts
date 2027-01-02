/**
 * Payee rules, as the write path plans them and the screens show them: make one from a payment (the Kalshi you just
 * made a Transfer), edit it, delete it, and "Not this time" on one payment it answered. A rule is one slot (`rule`),
 * so each of these is one change with history and Undo, and no row is written: the ledger applies rules as rows are
 * read (`effectiveLabels`). Pure; planned by changes.ts.
 */
import {
  asIsLabels,
  byRule,
  changedByYou,
  effectiveLabels,
  findRow,
  payeeOf,
  payeeWords,
  purchaseDate,
  RULE_TYPES,
  sameRuleScope,
  samePayee,
  NEW_YORK,
  type AccountId,
  type CategoryId,
  type Cents,
  type Labels,
  type LocalDate,
  type Payee,
  type PayeeRule,
  type RowId,
  type RowType,
} from "@tab/ledger";

import { formatCount } from "@/lib/counts";

import type { Planned } from "./changes";
import { categoryName, categoryProblem, withLedger } from "./plan-parts";
import { accountWords, deepEqual, type SourceRow, type TabState } from "./state";

/** What a rule sets: a type, a category (null: No category), or both. At least one. */
export interface RuleSets {
  type: RowType | null;
  category: { id: CategoryId | null } | null;
}

export type RuleChange =
  /**
   * A rule from the payment you're on (`rowId`): every payment with its payee, on its account only when
   * `onlyAccount`, gets `sets`. `replace` says yes to replacing the rule you already have for that payee there. The
   * payment itself joins the rule when what you set on it is exactly what the rule gives it.
   */
  | { kind: "makeRule"; rowId: RowId; onlyAccount: boolean; sets: RuleSets; replace?: boolean | undefined }
  | { kind: "editRule"; id: string; accountId: AccountId | null; sets: RuleSets }
  /** The rule goes; its payments are back to what they'd be without it. */
  | { kind: "deleteRule"; id: string }
  /** One payment a rule answered is yours from now on, as it was without the rule: the rule leaves it alone. */
  | { kind: "notThisTime"; rowId: RowId };

/** The rule `sets` would make (or the rule edited to), on `payee`. */
function ruleOf(id: string, payee: Payee, accountId: AccountId | null, sets: RuleSets): PayeeRule {
  return { id, payee, accountId, ...(sets.type ? { type: sets.type } : {}), ...(sets.category ? { categoryId: sets.category.id } : {}) };
}

/** Why a rule can't set this: nothing to set, a Refund, a category that's gone or archived. */
function setsProblem(state: TabState, sets: RuleSets): string | null {
  if (!sets.type && !sets.category) return "Pick a type or a category for the rule to set";
  if (sets.type && !RULE_TYPES.includes(sets.type)) return "A rule can't make payments refunds: a refund is of one charge you pick";
  return sets.category ? categoryProblem(state, sets.category.id) : null;
}

const rulesOf = (state: TabState) => state.ledger.rules ?? [];
const withRules = (state: TabState, rules: PayeeRule[]): TabState => withLedger(state, { ...state.ledger, rules });

/** What a rule sets, in words: "Type → Transfer", "Category → Rent", "Transfer · Investing". */
export function setsWords(state: TabState, rule: Pick<PayeeRule, "type" | "categoryId">): string {
  const category = rule.categoryId !== undefined ? categoryName(state, rule.categoryId) : null;
  if (rule.type && category) return `${rule.type} · ${category}`;
  return rule.type ? `Type → ${rule.type}` : `Category → ${category ?? "No category"}`;
}

/** Where a rule reaches, in words: "Any account", or "Chase College ··3955 only". */
export function scopeWords(state: TabState, accountId: AccountId | null): string {
  if (accountId === null) return "Any account";
  const account = state.accounts.find((a) => a.id === accountId);
  return `${account ? accountWords(account, {}, "short") : "One account"} only`;
}

/** A rule in a history entry: "Kalshi, Type → Transfer, any account". */
function ruleWords(state: TabState, rule: PayeeRule): string {
  return `${payeeWords(rule.payee)}, ${setsWords(state, rule)}, ${scopeWords(state, rule.accountId).toLowerCase()}`;
}

/**
 * The payment `rowId` joins the rule it started, when what you set on it is exactly what the rule gives it: its
 * labels of yours come off, and the rule answers it (a split, or anything else you set there, keeps it yours).
 */
function adopt(state: TabState, rowId: RowId): TabState {
  const row = findRow(state.ledger, rowId);
  const mine = state.ledger.labels[rowId];
  if (!row || !mine) return state;
  const labels = { ...state.ledger.labels };
  delete labels[rowId];
  const without = withLedger(state, { ...state.ledger, labels });
  return deepEqual(effectiveLabels(without.ledger, row), mine) ? without : state;
}

export function planRule(state: TabState, change: RuleChange, newId: () => string): Planned | string {
  const rules = rulesOf(state);
  switch (change.kind) {
    case "makeRule": {
      const row = findRow(state.ledger, change.rowId) as SourceRow | undefined;
      if (!row) return "That payment isn't here";
      const payee = payeeOf(row);
      if (!payee) return "A payment you added has no payee to make a rule for";
      if (change.onlyAccount && !row.accountId) return "That payment is on no account";
      const problem = setsProblem(state, change.sets);
      if (problem) return problem;
      const rule = ruleOf(newId(), payee, change.onlyAccount ? row.accountId : null, change.sets);
      const same = rules.find((r) => sameRuleScope(r, rule));
      if (same && !change.replace) return `You have a rule for ${payeeWords(payee)} already: replace it?`;
      const next = adopt(withRules(state, [...rules.filter((r) => r !== same), rule]), row.id);
      const before = same ? ruleWords(state, same) : "none";
      return { next, what: same ? "Rule replaced" : "Rule made", before, after: ruleWords(next, rule), entityId: rule.id, loose: [] };
    }
    case "editRule": {
      const old = rules.find((r) => r.id === change.id);
      if (!old) return "That rule isn't here";
      if (change.accountId !== null && !state.accounts.some((a) => a.id === change.accountId)) return "That account isn't here";
      const problem = setsProblem(state, change.sets);
      if (problem) return problem;
      const rule = ruleOf(old.id, old.payee, change.accountId, change.sets);
      const other = rules.find((r) => r.id !== old.id && sameRuleScope(r, rule));
      if (other) return `You have a rule for ${payeeWords(old.payee)} there already: edit or delete that one`;
      if (deepEqual(rule, old)) return "Nothing changed";
      const next = withRules(state, rules.map((r) => (r.id === old.id ? rule : r)));
      return { next, what: "Rule", before: ruleWords(state, old), after: ruleWords(next, rule), entityId: rule.id, loose: [] };
    }
    case "deleteRule": {
      const old = rules.find((r) => r.id === change.id);
      if (!old) return "That rule isn't here";
      const next = withRules(state, rules.filter((r) => r.id !== old.id));
      return { next, what: "Rule deleted", before: ruleWords(state, old), after: "none", entityId: old.id, loose: [] };
    }
    case "notThisTime": {
      const row = findRow(state.ledger, change.rowId);
      const answered = row ? byRule(state.ledger, row) : null;
      if (!row || !answered) return "No rule answers that payment";
      // Yours from now on, as it would be without the rule: the rule leaves it, and it asks you like any payment.
      const next = withLedger(state, { ...state.ledger, labels: { ...state.ledger.labels, [row.id]: asIsLabels(row) } });
      return { next, what: "Not this time", before: `by your ${payeeWords(answered.rule.payee)} rule`, after: "yours", entityId: row.id, rowId: row.id, loose: [] };
    }
  }
}

/** A rule's slot problems for `invalid()`: what it points at is here and usable, and one rule per payee and account. */
export function ruleProblems(state: TabState): { key: string; words: string }[] {
  const problems: { key: string; words: string }[] = [];
  const rules = rulesOf(state);
  const accounts = new Set(state.accounts.map((a) => a.id));
  for (const rule of rules) {
    if (rule.accountId !== null && !accounts.has(rule.accountId)) problems.push({ key: `rule-account-gone:${rule.id}`, words: "A rule is for an account that's gone" });
    if (rule.categoryId) {
      const category = state.categories.find((c) => c.id === rule.categoryId);
      if (!category || category.mergedInto) problems.push({ key: `rule-category-gone:${rule.id}`, words: "A rule sets a category that's gone" });
      else if (category.archived) problems.push({ key: `rule-category-archived:${rule.id}`, words: `Your ${payeeWords(rule.payee)} rule sets ${category.name}, which would be archived: change the rule first` });
    }
    if (rules.some((r) => r.id < rule.id && sameRuleScope(r, rule))) problems.push({ key: `rule-twice:${rule.id}`, words: `You have a rule for ${payeeWords(rule.payee)} already` });
  }
  return problems;
}

// ---------------------------------------------------------------- what the screens show

/** One payment in a rule's preview: what it is now, and what the rule makes it. */
export interface RulePreviewLine {
  rowId: RowId;
  name: string;
  date: LocalDate;
  amount: Cents;
  /** "Spending → Transfer", or "Restaurants → Rent" where only the category moves. */
  from: string;
  to: string;
}

/** A payment with the payee that stays as it is because you changed it yourself, and how. */
export interface RuleKeptLine {
  rowId: RowId;
  name: string;
  date: LocalDate;
  amount: Cents;
  /** "you made it Income", "split with Alex", "you set Dining". */
  why: string;
}

export interface RulePreview {
  payee: string;
  /** The account it would be on only ("Chase College ··3955"), else null. */
  account: string | null;
  /** What it sets, in words. */
  sets: string;
  /** Payments it changes now, newest first (the payment you're on included, when it joins). */
  changes: RulePreviewLine[];
  /** Payments with the payee you changed yourself: they stay as they are. */
  kept: RuleKeptLine[];
  /** The rule this replaces, in words, when you already have one for the payee there. */
  replaces: string | null;
}

/** What a label is, in one word for a preview: its type, or its category where the type doesn't move. */
function moved(state: TabState, before: Labels, after: Labels): { from: string; to: string } | null {
  if (before.type !== after.type) return { from: before.type, to: after.type };
  if (before.categoryId !== after.categoryId) return { from: categoryName(state, before.categoryId), to: categoryName(state, after.categoryId) };
  return null;
}

/** How a payment you changed yourself differs from how the bank had it, in a few words. */
function yoursWhy(state: TabState, row: SourceRow, labels: Labels): string {
  const others = labels.shares.filter((s) => s.person !== "me");
  if (others.length > 0) {
    const first = state.ledger.people.find((p) => p.id === others[0]?.person)?.name.split(" ")[0] ?? "someone";
    return others.length === 1 ? `split with ${first}` : `split with ${first} and ${formatCount(others.length - 1)} more`;
  }
  const asIs = asIsLabels(row);
  if (labels.type !== asIs.type) return `you made it ${labels.type}`;
  if (labels.categoryId !== asIs.categoryId) return `you set ${categoryName(state, labels.categoryId)}`;
  return "you changed it";
}

/**
 * What a rule would do, before it's saved: planned exactly as the write path would (`planRule`), then every payment
 * with the payee read before and after. The offer's count and the preview's list are this one answer.
 */
export function rulePreview(state: TabState, change: Extract<RuleChange, { kind: "makeRule" | "editRule" }>): RulePreview | string {
  const planned = planRule(state, { ...change, ...(change.kind === "makeRule" ? { replace: true } : {}) }, () => "preview");
  if (typeof planned === "string") return planned;
  const rule = (planned.next.ledger.rules ?? []).find((r) => r.id === planned.entityId);
  if (!rule) return "That rule isn't here";
  const before = state;
  const after = planned.next;
  const mine = (row: SourceRow) => samePayee(payeeOf(row) ?? { name: "", via: null, direction: null }, rule.payee) && (rule.accountId === null || row.accountId === rule.accountId);
  const rows = after.ledger.rows.filter((r) => !r.removed && mine(r)).sort((a, b) => purchaseDate(b, NEW_YORK).localeCompare(purchaseDate(a, NEW_YORK)) || a.id.localeCompare(b.id));
  const changes: RulePreviewLine[] = [];
  const kept: RuleKeptLine[] = [];
  const adopted = change.kind === "makeRule" ? change.rowId : null;
  for (const row of rows) {
    const line = { rowId: row.id, name: row.name, date: purchaseDate(row, NEW_YORK), amount: row.amount };
    if (changedByYou(after.ledger, row)) {
      kept.push({ ...line, why: yoursWhy(before, row, effectiveLabels(after.ledger, row)) });
      continue;
    }
    // The payment you're on reads from what it was before you changed it, as the rule takes it over.
    const was = row.id === adopted ? asIsLabels(row) : effectiveLabels(before.ledger, row);
    const m = moved(before, was, effectiveLabels(after.ledger, row));
    if (m) changes.push({ ...line, ...m });
  }
  const old = change.kind === "makeRule" ? rulesOf(state).find((r) => sameRuleScope(r, rule)) : undefined;
  const account = rule.accountId ? state.accounts.find((a) => a.id === rule.accountId) : undefined;
  return {
    payee: payeeWords(rule.payee),
    account: account ? accountWords(account, {}, "short") : null,
    sets: setsWords(after, rule),
    changes,
    kept,
    replaces: old ? `${payeeWords(old.payee)}: ${setsWords(state, old)}` : null,
  };
}

/** One rule on the Rules list: its payee, what it sets, where, and how many payments it answers now. */
export interface RuleLine {
  id: string;
  payee: string;
  sets: string;
  scope: string;
  answers: number;
  type: RowType | null;
  categoryId: CategoryId | null | undefined;
  accountId: AccountId | null;
}

/** Your rules, by payee: what the Rules list and a rule's page show. */
export function ruleLines(state: TabState): RuleLine[] {
  const answers = new Map<string, number>();
  for (const row of state.ledger.rows) {
    if (row.removed) continue;
    const by = byRule(state.ledger, row);
    if (by) answers.set(by.rule.id, (answers.get(by.rule.id) ?? 0) + 1);
  }
  return rulesOf(state)
    .map((rule) => ({
      id: rule.id,
      payee: payeeWords(rule.payee),
      sets: setsWords(state, rule),
      scope: scopeWords(state, rule.accountId),
      answers: answers.get(rule.id) ?? 0,
      type: rule.type ?? null,
      categoryId: rule.categoryId,
      accountId: rule.accountId,
    }))
    .sort((a, b) => a.payee.localeCompare(b.payee) || a.scope.localeCompare(b.scope));
}

/** The payments a rule answers now, newest first: a rule's page lists them. */
export function rowsAnsweredBy(state: TabState, ruleId: string): RowId[] {
  return state.ledger.rows
    .filter((r) => !r.removed && byRule(state.ledger, r)?.rule.id === ruleId)
    .sort((a, b) => purchaseDate(b, NEW_YORK).localeCompare(purchaseDate(a, NEW_YORK)) || a.id.localeCompare(b.id))
    .map((r) => r.id);
}

/** The rule answering a row, as the row shows it ("by rule"). Null: none. */
export interface RuleOn {
  id: string;
  /** Its payee in words: "Kalshi". */
  payee: string;
  /** What it made the row, in words: "Transfer", "Rent", "Transfer · Rent". */
  to: string;
  /** Which of the row's labels it sets. */
  sets: "type" | "category" | "both";
}

export function ruleOn(state: TabState, row: SourceRow): RuleOn | null {
  const by = byRule(state.ledger, row);
  if (!by) return null;
  // What the rule sets, as it sets it (a type the row had already is still the rule's answer).
  const type = by.rule.type !== undefined && by.labels.type === by.rule.type;
  const category = by.rule.categoryId !== undefined;
  const sets = type && category ? "both" : type ? "type" : "category";
  const to = [type ? by.labels.type : null, category ? categoryName(state, by.labels.categoryId) : null].filter(Boolean).join(" · ");
  return { id: by.rule.id, payee: payeeWords(by.rule.payee), to, sets };
}

