import "server-only";
import { schema as s, type UserTx } from "@tab/db";
import { and, eq, isNull } from "drizzle-orm";

import { changeIn } from "@/lib/server/labels/write-path";
import type { PlaidTransaction } from "./api";

/** Plaid's own words for fees; a Venmo instant transfer fee is filed under them, whatever Plaid's category says (F5). */
export const FEES = "BANK_FEES";

/** A Venmo row that is the instant transfer fee (Plaid's sandbox files it under general services). */
export const isVenmoFee = (t: Pick<PlaidTransaction, "name" | "merchant_name">) => /instant transfer fee/i.test(`${t.merchant_name ?? ""} ${t.name ?? ""}`);

/**
 * The default home for fees: BANK_FEES lands in your Fees category (made if
 * you have none), through the write path as the sync. Only when you haven't
 * mapped BANK_FEES yourself; your own choice always stands.
 */
export async function ensureFeesMapping(tx: UserTx, userId: string): Promise<void> {
  const [mapped] = await tx.select({ id: s.bankCategoryMappings.id }).from(s.bankCategoryMappings).where(eq(s.bankCategoryMappings.bankCategory, FEES));
  if (mapped) return;
  const fees = () =>
    tx
      .select({ id: s.categories.id, archived: s.categories.archived })
      .from(s.categories)
      .where(and(eq(s.categories.name, "Fees"), isNull(s.categories.mergedIntoId)))
      .then((rows) => rows[0]);
  if (!(await fees())) await changeIn(tx, userId, "sync", { kind: "createCategory", name: "Fees", parentId: null, color: "gray" });
  const category = await fees();
  // You archived Fees: that's your call, so nothing is mapped to it.
  if (category && !category.archived) await changeIn(tx, userId, "sync", { kind: "mapBankCategory", name: FEES, categoryId: category.id });
}
