import type { Change, ChangeKind } from "@/lib/labels/changes";
import * as actions from "@/lib/server/labels/actions";
import type { ChangeResult } from "@/lib/server/labels/write-path";

/** The changes only Tab makes (the sync): no screen sends them, so no action takes them. */
type TabsOwn = "carryOver" | "addDefaultCategories" | "backToAsIs" | "turnPair";

/**
 * The server action (the one write path) for every change a screen or sheet can make: one map, complete by type, so a
 * change the write path knows can never reach a screen that "can't make it yet" (the store and the sheets both send
 * through this). Each action requires sign-in and runs as the signed-in user.
 */
export const actionFor: { [K in Exclude<ChangeKind, TabsOwn>]: (input: Omit<Extract<Change, { kind: K }>, "kind">) => Promise<ChangeResult> } = {
  setType: actions.setType,
  setCategory: actions.setCategory,
  setNote: actions.setNote,
  review: actions.review,
  splitEven: actions.splitEven,
  splitCustom: actions.splitCustom,
  justMe: actions.justMe,
  notMine: actions.notMine,
  addPerson: actions.addPerson,
  removePerson: actions.removePerson,
  refund: actions.refund,
  link: actions.link,
  linkToPerson: actions.linkToPerson,
  unlink: actions.unlink,
  paidInCash: actions.paidInCash,
  onMe: actions.onMe,
  onMeFor: actions.onMeFor,
  unsettle: actions.unsettle,
  setRestIsIncome: actions.setRestIsIncome,
  notPayback: actions.notPayback,
  paidBackFor: actions.paidBackFor,
  paidAnotherWay: actions.paidAnotherWay,
  removeCashPayment: actions.removeCashPayment,
  pairTransfer: actions.pairTransfer,
  unpair: actions.unpair,
  keepPair: actions.keepPair,
  pickTie: actions.pickTie,
  dismissLoose: actions.dismissLoose,
  takeOffDropped: actions.takeOffDropped,
  createCategory: actions.createCategory,
  renameCategory: actions.renameCategory,
  setParent: actions.setParent,
  setColor: actions.setColor,
  archiveCategory: actions.archiveCategory,
  mergeCategory: actions.mergeCategory,
  mapBankCategory: actions.mapBankCategory,
  createPerson: actions.createPerson,
  forgetName: actions.forgetName,
  renamePerson: actions.renamePerson,
  setVenmoHandle: actions.setVenmoHandle,
  deletePerson: actions.deletePerson,
  setStartingBalance: actions.setStartingBalance,
  removeStartingBalance: actions.removeStartingBalance,
  addRow: actions.addRow,
  editRow: actions.editRow,
  deleteRow: actions.deleteRow,
  makeRule: actions.makeRule,
  editRule: actions.editRule,
  deleteRule: actions.deleteRule,
  notThisTime: actions.notThisTime,
};

/** Sends a change through its action: one function, the kind picked here and the rest passed as its input. */
export function sendChange(change: Change): Promise<ChangeResult> {
  if (change.kind === "carryOver" || change.kind === "addDefaultCategories" || change.kind === "backToAsIs" || change.kind === "turnPair") return Promise.resolve({ ok: false, error: "Only Tab makes that change" });
  const { kind, ...input } = change;
  return (actionFor[kind] as (input: unknown) => Promise<ChangeResult>)(input);
}
