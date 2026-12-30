import type { Account } from "@tab/ledger";

/** Plaid's "Venmo - Personal" (F1: listed with transactions). */
export const VENMO_INSTITUTION = "ins_132083";

/**
 * What kind of account this is, the one place Tab works it out: Venmo by its
 * Plaid institution (Plaid sends Venmo as depository / checking, so its type
 * and subtype can't tell it from a bank), a card by its type, else checking.
 * The ledger's pairing, the Accounts screen and the sync all read it here.
 */
export function accountKind(a: { type: string; institutionId: string | null }): Account["kind"] {
  if (a.institutionId === VENMO_INSTITUTION) return "venmo";
  return a.type === "credit" ? "credit" : "checking";
}
