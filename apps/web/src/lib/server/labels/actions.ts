"use server";

/**
 * One typed server action per thing a person does to their labels. Every
 * one requires sign-in (authedAction) and runs the one write path as the
 * signed-in user, so it can only touch their own rows: another user's ids
 * are simply not in their state, and are refused as "isn't here".
 */
import { withUser } from "@tab/db";

import type { Change, ChangeKind } from "@/lib/labels/changes";
import { ownerDb } from "@/lib/server/db";
import { authedAction, type SignedInUser } from "@/lib/server/session";

import { pickPending as pickPendingRow } from "@/lib/server/plaid/questions";

import { canUndo, undoHeldBack } from "@/lib/labels/apply";
import { rulePreview, type RulePreview } from "@/lib/labels/rules";
import { parseChange } from "@/lib/labels/schema";
import type { Draft } from "@/lib/labels/drafts";
import { parseKey, parsePlace, readScreen as readScreenOf, readWhole } from "@/lib/server/screens/read";
import { filterRows } from "@/lib/server/screens/activity";
import { activityMore, moneyInLists } from "@/lib/server/screens/screens";
import type { HistoryAsk, ScreenKey, ShownHistory } from "@/lib/tab/screen";
import { filtersFrom, type Place } from "@/lib/tab/views";

import { clearDraft as clearDraftOf, confirmDrafts, readDrafts as readDraftsOf, saveDraft as saveDraftOf, undoSave as undoSaveOf, type Seen } from "./drafts";
import { readState } from "./read";
import { yearIn } from "@/lib/dates";
import { change, type ChangeResult, historyWithVersions, onOf, preview as previewOf, runPairing, undo as undoOf } from "./write-path";

type Input<K extends ChangeKind> = Omit<Extract<Change, { kind: K }>, "kind">;

/** The action for one kind of change: the caller sends only its fields; the kind is fixed here. */
const act =
  <K extends ChangeKind>(kind: K) =>
  (user: SignedInUser, input: Input<K>) =>
    change(ownerDb(), user.id, "user", { ...(typeof input === "object" && input !== null ? input : {}), kind });

// A row's labels
export const setType = authedAction(act("setType"));
export const setCategory = authedAction(act("setCategory"));
export const setNote = authedAction(act("setNote"));
export const review = authedAction(act("review"));
export const splitEven = authedAction(act("splitEven"));
export const splitCustom = authedAction(act("splitCustom"));
export const justMe = authedAction(act("justMe"));
export const notMine = authedAction(act("notMine"));
export const addPerson = authedAction(act("addPerson"));
export const removePerson = authedAction(act("removePerson"));
export const refund = authedAction(act("refund"));
// Money in, and how shares end
export const link = authedAction(act("link"));
export const linkToPerson = authedAction(act("linkToPerson"));
export const unlink = authedAction(act("unlink"));
export const paidInCash = authedAction(act("paidInCash"));
export const onMe = authedAction(act("onMe"));
export const onMeFor = authedAction(act("onMeFor"));
export const unsettle = authedAction(act("unsettle"));
export const setRestIsIncome = authedAction(act("setRestIsIncome"));
export const notPayback = authedAction(act("notPayback"));
export const paidBackFor = authedAction(act("paidBackFor"));
export const paidAnotherWay = authedAction(act("paidAnotherWay"));
export const removeCashPayment = authedAction(act("removeCashPayment"));
// The same money in two places
export const pairTransfer = authedAction(act("pairTransfer"));
export const unpair = authedAction(act("unpair"));
export const keepPair = authedAction(act("keepPair"));
export const pickTie = authedAction(act("pickTie"));
export const dismissLoose = authedAction(act("dismissLoose"));
export const takeOffDropped = authedAction(act("takeOffDropped"));
/** Which dropped pending row a posted row replaced (E4): its labels move to the posted row, as you. */
export const pickPending = authedAction((user, choice: { postedRowId: string; pendingRowId: string }) => {
  const { postedRowId, pendingRowId } = (typeof choice === "object" && choice !== null ? choice : {}) as Partial<typeof choice>;
  if (typeof postedRowId !== "string" || typeof pendingRowId !== "string") return Promise.resolve<ChangeResult>({ ok: false, error: "That isn't one of the rows to pick from" });
  return withUser(ownerDb(), user.id, (tx) => pickPendingRow(tx, user.id, { postedRowId, pendingRowId }));
});
/** Runs transfer pairing now (the sync runs it after rows arrive), as Tab's own rule: who is "sync". */
export const findPairs = authedAction((user) => runPairing(ownerDb(), user.id));
// Categories
export const createCategory = authedAction(act("createCategory"));
export const renameCategory = authedAction(act("renameCategory"));
export const setParent = authedAction(act("setParent"));
export const setColor = authedAction(act("setColor"));
export const archiveCategory = authedAction(act("archiveCategory"));
export const mergeCategory = authedAction(act("mergeCategory"));
export const mapBankCategory = authedAction(act("mapBankCategory"));
// People, and debts from before Tab
export const createPerson = authedAction(act("createPerson"));
export const renamePerson = authedAction(act("renamePerson"));
export const forgetName = authedAction(act("forgetName"));
export const setVenmoHandle = authedAction(act("setVenmoHandle"));
export const deletePerson = authedAction(act("deletePerson"));
export const setStartingBalance = authedAction(act("setStartingBalance"));
export const removeStartingBalance = authedAction(act("removeStartingBalance"));
// Rows you add yourself: money your bank won't show. Only these can be edited or deleted.
export const addRow = authedAction(act("addRow"));
export const editRow = authedAction(act("editRow"));
export const deleteRow = authedAction(act("deleteRow"));
// Payee rules: made from a payment, edited and deleted on Rules, and "Not this time" on one payment a rule answered.
export const makeRule = authedAction(act("makeRule"));
export const editRule = authedAction(act("editRule"));
export const deleteRule = authedAction(act("deleteRule"));
export const notThisTime = authedAction(act("notThisTime"));

// To review's drafts: saved per row, never labels; Confirm sends the ones you keep through the write path as one batch.
export const saveDraft = authedAction((user, input: { rowId: string; draft: Draft; seen: Seen }) => {
  const { rowId, draft, seen } = (typeof input === "object" && input !== null ? input : {}) as Partial<typeof input>;
  return saveDraftOf(ownerDb(), user.id, rowId, draft, seen);
});
export const clearDraft = authedAction((user, rowId: string) => clearDraftOf(ownerDb(), user.id, rowId));
export const readDrafts = authedAction((user) => readDraftsOf(ownerDb(), user.id));
export const previewConfirm = authedAction((user, rowIds: string[]) => confirmDrafts(ownerDb(), user.id, rowIds, "preview"));
export const confirm = authedAction((user, rowIds: string[]) => confirmDrafts(ownerDb(), user.id, rowIds, "confirm"));
/** Save's Undo: the entries that Save wrote, undone together, and those cards' answers back as drafts. */
export const undoSave = authedAction((user, input: { entries: string[]; drafts: { rowId: string; draft: Draft }[] }) =>
  undoSaveOf(ownerDb(), user.id, input?.entries, input?.drafts),
);

/** What a rule would do before it's saved: every payment that changes (from → to), and those you changed yourself, which stay. */
export const previewRule = authedAction(async (user, input: unknown): Promise<{ ok: true; preview: RulePreview } | { ok: false; error: string }> => {
  const parsed = parseChange(input);
  if (!parsed || (parsed.kind !== "makeRule" && parsed.kind !== "editRule")) return { ok: false, error: "That isn't a rule Tab knows" };
  const preview = rulePreview(await readState(ownerDb(), user.id), parsed);
  return typeof preview === "string" ? { ok: false, error: preview } : { ok: true, preview };
});

// What a change would do, without saving it (the sheets' live amounts)
export const preview = authedAction((user, input: Change) => previewOf(ownerDb(), user.id, input));

// History
export const undo = authedAction((user, entryId: string) => undoOf(ownerDb(), user.id, "user", entryId));
/**
 * A row's history (every version's), or the recent changes to your categories or your rules: newest last, at most `limit`
 * (the newest), each with whether Undo would work on it now (the write path's own answer, over your whole state),
 * and which of the rows its added-row versions name are still here (where a row you added is now).
 */
export const history = authedAction(async (user, ask?: HistoryAsk): Promise<ShownHistory> => {
  const rowId = typeof ask?.rowId === "string" ? ask.rowId : undefined;
  const limit = typeof ask?.limit === "number" && Number.isInteger(ask.limit) && ask.limit > 0 ? ask.limit : undefined;
  const about = ask?.about === "categories" || ask?.about === "rules" ? ask.about : null;
  if (!rowId && !about) return { entries: [], here: [] };
  const { entries: all, versions, others } = await historyWithVersions(ownerDb(), user.id, rowId);
  const thisYear = yearIn(new Date());
  const slots: readonly string[] = about === "rules" ? ["rule"] : ["category", "bankMap"];
  const chosen = rowId ? all : all.filter((e) => e.patches.some((p) => slots.includes(p.slot.k)));
  const entries = limit ? chosen.slice(-limit) : chosen;
  const state = await readState(ownerDb(), user.id);
  const rows = new Set(state.ledger.rows.map((r) => r.id));
  const named = entries.flatMap((e) => e.patches.flatMap((p) => (p.slot.k === "addedRow" ? [p.slot.rowId] : [])));
  return {
    entries: entries.map((e) => {
      // Exactly what Undo would run on it: Tab's entries and carries undo their own way (`undoEntry`).
      const of = { patches: e.patches, entityId: e.entityId, ...(e.rowId ? { rowId: e.rowId } : {}), madeByTab: e.who !== "user", kind: e.kind };
      const undoable = canUndo(state, of);
      const heldBack = undoable ? null : undoHeldBack(state, of);
      return { ...e, undoable, ...(heldBack ? { heldBack } : {}), ...onOf(state, e, rowId, versions, others, thisYear) };
    }),
    here: [...new Set(named)].filter((id) => rows.has(id)),
  };
});

// Reading: one screen's view (only what it shows), and Activity's next page.
export const readScreen = authedAction(async (user, key: ScreenKey) => {
  const parsed = parseKey(key);
  if (!parsed) throw new Error("That isn't a screen Tab knows");
  return readScreenOf(user.id, parsed);
});
export const moreActivity = authedAction(async (user, input: { query: string; after: Place }) => {
  const after = parsePlace(input?.after);
  const query = typeof input?.query === "string" && input.query.length <= 2_000 ? input.query : null;
  if (!after || query === null) throw new Error("That isn't a place in Activity");
  return activityMore((await readWhole(user.id)).tab, query, after);
});
/** How many rows Activity would list for the filters in `query` (the Filters and Dates sheets' "Show N payments"). */
export const activityCount = authedAction(async (user, query: string) => {
  if (typeof query !== "string" || query.length > 2_000) throw new Error("Those aren't filters Tab knows");
  return filterRows((await readWhole(user.id)).tab, filtersFrom(new URLSearchParams(query))).length;
});
/** The lists a money-in card picks from (every purchase, every charge), as saved: read when one is on screen. */
export const moneyIn = authedAction(async (user) => moneyInLists(await readState(ownerDb(), user.id)));

