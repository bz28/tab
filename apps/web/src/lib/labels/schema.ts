/**
 * The shape every change must have, checked at runtime before the write path
 * plans it: a change comes from the browser, so nothing about it is trusted.
 * Ownership is checked later, against the signed-in user's own state.
 */
import { z } from "zod";

import type { Change } from "./changes";
import { categoryColors } from "./state";

const id = z.string().min(1).max(64);
const cents = z.number().int().safe();
const rowType = z.enum(["Spending", "Income", "Transfer", "Payback", "Refund"]);
const shareRef = z.union([z.strictObject({ rowId: id, person: id }), z.strictObject({ startingBalanceId: id })]);
const name = z.string().max(200);
const color = z.enum(categoryColors);

const loose = z.union([
  z.strictObject({ kind: z.literal("link"), share: shareRef, amount: cents }),
  z.strictObject({ kind: z.enum(["cash", "onMe"]), share: shareRef, amount: cents }),
  z.strictObject({ kind: z.literal("refund"), of: id }),
]);

/** What a payee rule sets: a type (never a refund), a category (null id: No category), or both. */
const ruleSets = z.strictObject({ type: z.enum(["Spending", "Income", "Transfer", "Payback"]).nullable(), category: z.strictObject({ id: id.nullable() }).nullable() });

const change = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("setType"), rowId: id, type: rowType, unpair: z.boolean().optional(), takeShares: z.boolean().optional() }),
  z.strictObject({ kind: z.literal("setCategory"), rowId: id, categoryId: id.nullable() }),
  z.strictObject({ kind: z.literal("setNote"), rowId: id, note: z.string().max(2000) }),
  z.strictObject({ kind: z.literal("review"), rowId: id }),
  z.strictObject({ kind: z.literal("splitEven"), rowId: id, people: z.array(id).max(50) }),
  z.strictObject({ kind: z.literal("splitCustom"), rowId: id, shares: z.array(z.strictObject({ person: id, amount: cents })).max(50) }),
  z.strictObject({ kind: z.literal("justMe"), rowId: id }),
  z.strictObject({ kind: z.literal("notMine"), rowId: id, people: z.array(id).max(50) }),
  z.strictObject({ kind: z.literal("addPerson"), rowId: id, person: id }),
  z.strictObject({ kind: z.literal("removePerson"), rowId: id, person: id }),
  z.strictObject({ kind: z.literal("refund"), rowId: id, of: id, takeShares: z.boolean().optional() }),
  z.strictObject({ kind: z.literal("carryOver"), fromRowId: id, toRowId: id }),
  z.strictObject({ kind: z.literal("link"), paymentRowId: id, picks: z.array(z.strictObject({ share: shareRef, amount: cents.optional() })).min(1).max(100), sender: id.optional() }),
  z.strictObject({ kind: z.literal("linkToPerson"), paymentRowId: id, person: id, amount: cents.optional() }),
  z.strictObject({ kind: z.literal("unlink"), paymentRowId: id, share: shareRef, takeShare: z.boolean().optional() }),
  z.strictObject({ kind: z.literal("paidInCash"), share: shareRef, amount: cents.optional() }),
  z.strictObject({ kind: z.literal("onMe"), share: shareRef, amount: cents.optional() }),
  z.strictObject({ kind: z.literal("onMeFor"), person: id, amount: cents, shares: z.array(shareRef).min(1).max(100).optional() }),
  z.strictObject({ kind: z.literal("unsettle"), settlement: z.enum(["cash", "onMe"]), share: shareRef }),
  z.strictObject({ kind: z.literal("setRestIsIncome"), paymentRowId: id, restIsIncome: z.boolean() }),
  z.strictObject({ kind: z.literal("notPayback"), paymentRowId: id }),
  z.strictObject({
    kind: z.literal("paidBackFor"),
    paymentRowId: id,
    from: z.union([z.strictObject({ person: id }), z.strictObject({ name })]),
    picks: z
      .array(z.union([z.strictObject({ rowId: id, amount: cents }), z.strictObject({ startingBalanceId: id, amount: cents }), z.strictObject({ beforeTab: z.literal(true), amount: cents })]))
      .min(1)
      .max(50),
    leaveRest: z.boolean().optional(),
    restIsIncome: z.boolean().optional(),
  }),
  z.strictObject({
    kind: z.literal("paidAnotherWay"),
    id: id.optional(),
    person: id,
    amount: cents,
    date: z.string().max(10),
    how: z.string().max(200),
    note: z.string().max(2000).optional(),
    shares: z.array(shareRef).min(1).max(100).optional(),
  }),
  z.strictObject({ kind: z.literal("removeCashPayment"), id }),
  z.strictObject({ kind: z.literal("pairTransfer"), hiddenRowId: id, countedRowId: id }),
  z.strictObject({ kind: z.literal("unpair"), hiddenRowId: id, askedOn: id.optional() }),
  z.strictObject({ kind: z.literal("keepPair"), hiddenRowId: id, amounts: z.strictObject({ hidden: cents, counted: cents }), askedOn: id.optional() }),
  z.strictObject({ kind: z.literal("pickTie"), rowId: id, pick: id.nullable() }),
  z.strictObject({ kind: z.literal("dismissLoose"), rowId: id, item: loose }),
  z.strictObject({ kind: z.literal("takeOffDropped"), settlement: z.enum(["link", "cash"]), share: shareRef, paymentRowId: id.optional(), cashPaymentId: id.optional() }),
  z.strictObject({ kind: z.literal("createCategory"), name, parentId: id.nullable(), color }),
  z.strictObject({ kind: z.literal("renameCategory"), id, name }),
  z.strictObject({ kind: z.literal("setParent"), id, parentId: id.nullable() }),
  z.strictObject({ kind: z.literal("setColor"), id, color }),
  z.strictObject({ kind: z.literal("archiveCategory"), id, archived: z.boolean(), bankTo: id.nullable().optional() }),
  z.strictObject({ kind: z.literal("mergeCategory"), from: id, into: id }),
  z.strictObject({ kind: z.literal("mapBankCategory"), name: z.string().min(1).max(200), categoryId: id.nullable() }),
  z.strictObject({ kind: z.literal("createPerson"), name, owes: z.strictObject({ amount: cents, date: z.string().max(10) }).optional() }),
  z.strictObject({ kind: z.literal("deletePerson"), id }),
  z.strictObject({ kind: z.literal("renamePerson"), id, name }),
  z.strictObject({ kind: z.literal("forgetName"), name }),
  z.strictObject({ kind: z.literal("setVenmoHandle"), id, handle: z.string().max(100) }),
  z.strictObject({ kind: z.literal("setStartingBalance"), id: id.optional(), person: id, amount: cents, date: z.string().max(10) }),
  z.strictObject({ kind: z.literal("removeStartingBalance"), id }),
  z.strictObject({ kind: z.literal("addRow"), amount: cents, date: z.string().max(10), name, how: z.string().max(200), categoryId: id.nullable().optional(), people: z.array(id).max(50).optional() }),
  z.strictObject({ kind: z.literal("editRow"), rowId: id, amount: cents, date: z.string().max(10), name, how: z.string().max(200) }),
  z.strictObject({ kind: z.literal("deleteRow"), rowId: id }),
  z.strictObject({ kind: z.literal("makeRule"), rowId: id, onlyAccount: z.boolean(), sets: ruleSets, replace: z.boolean().optional() }),
  z.strictObject({ kind: z.literal("editRule"), id, accountId: id.nullable(), sets: ruleSets }),
  z.strictObject({ kind: z.literal("deleteRule"), id }),
  z.strictObject({ kind: z.literal("notThisTime"), rowId: id }),
]);

/** The change, if it has a change's shape; otherwise null. */
export function parseChange(input: unknown): Change | null {
  const parsed = change.safeParse(input);
  return parsed.success ? (parsed.data as Change) : null;
}
