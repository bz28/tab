"use server";

/**
 * One typed server action per thing a person does to their labels. Every
 * one requires sign-in (authedAction) and runs the one write path as the
 * signed-in user, so it can only touch their own rows: another user's ids
 * are simply not in their state, and are refused as "isn't here".
 */
import type { LocalDate } from "@tab/ledger";

import type { Change, ChangeKind } from "@/lib/labels/changes";
import { ownerDb } from "@/lib/server/db";
import { authedAction, type SignedInUser } from "@/lib/server/session";

import { readTab as read } from "./read";
import { change, history as historyOf, preview as previewOf, runPairing, undo as undoOf } from "./write-path";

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
export const unsettle = authedAction(act("unsettle"));
export const setRestIsIncome = authedAction(act("setRestIsIncome"));
export const notPayback = authedAction(act("notPayback"));
// The same money in two places
export const pairTransfer = authedAction(act("pairTransfer"));
export const unpair = authedAction(act("unpair"));
export const pickTie = authedAction(act("pickTie"));
export const dismissLoose = authedAction(act("dismissLoose"));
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
export const setStartingBalance = authedAction(act("setStartingBalance"));
export const removeStartingBalance = authedAction(act("removeStartingBalance"));

// What a change would do, without saving it (the sheets' live amounts)
export const preview = authedAction((user, input: Change) => previewOf(ownerDb(), user.id, input));

// History
export const undo = authedAction((user, entryId: string) => undoOf(ownerDb(), user.id, "user", entryId));
export const history = authedAction((user, rowId?: string) => historyOf(ownerDb(), user.id, typeof rowId === "string" ? rowId : undefined));

// Reading: everything the screens show, with totals for a range (by purchase day, New York time).
export const readTab = authedAction((user, range?: { from?: LocalDate; to?: LocalDate }) =>
  read(ownerDb(), user.id, {
    ...(typeof range?.from === "string" ? { from: range.from } : {}),
    ...(typeof range?.to === "string" ? { to: range.to } : {}),
  }),
);
