/**
 * Loads the made-up December into one fake user, with a few rows already
 * split, linked, refunded and paired through the write path (so they have
 * history), for the screens and the demo. Fake data only.
 *
 *   DATABASE_URL=... pnpm --filter @tab/web seed:december
 *   SEED_EMAIL=you@example.com ...   (load it into the account you signed up with)
 *
 * Safe to run twice: a user who already has rows is left alone.
 */
import { createDb, schema as s } from "@tab/db";
import { ME } from "@tab/ledger";
import { eq } from "drizzle-orm";

import type { Change } from "@/lib/labels/changes";
import { loadDecember } from "@/lib/server/labels/december";
import { change } from "@/lib/server/labels/write-path";

const email = process.env.SEED_EMAIL || "december@example.com";
const { db, close } = createDb(process.env.DATABASE_URL ?? "");
try {
  const [found] = await db.select({ id: s.users.id }).from(s.users).where(eq(s.users.email, email));
  const user = found ?? (await db.insert(s.users).values({ name: "December Demo", email }).returning({ id: s.users.id }))[0];
  if (!user) throw new Error("no user");
  const [anyRow] = await db.select({ id: s.transactions.id }).from(s.transactions).where(eq(s.transactions.userId, user.id)).limit(1);
  if (anyRow) {
    console.log(`${email} already has rows; left alone`);
  } else {
    const ids = await loadDecember(db, user.id);
    const row = (id: string) => ids.rows[id] ?? "";
    const person = (id: string) => ids.people[id] ?? "";
    const share = (rowId: string, p: string) => ({ rowId: row(rowId), person: person(p) });
    const changes: Change[] = [
      { kind: "splitCustom", rowId: row("tickets"), shares: [{ person: ME, amount: -6000 }, { person: person("alex"), amount: -7000 }, { person: person("sam"), amount: -7000 }] },
      { kind: "link", paymentRowId: row("venmo-alex-tickets"), picks: [{ share: share("tickets", "alex") }] },
      { kind: "splitEven", rowId: row("dinner-tacos"), people: [ME, person("alex")] },
      { kind: "splitEven", rowId: row("carbone"), people: [ME, person("sam")] },
      { kind: "refund", rowId: row("carbone-refund"), of: row("carbone") },
      { kind: "splitEven", rowId: row("lilia-pending"), people: [ME, person("jordan")] },
      { kind: "pairTransfer", hiddenRowId: row("chase-venmo-sushi"), countedRowId: row("venmo-sam-sushi") },
      { kind: "pairTransfer", hiddenRowId: row("card-payment-out"), countedRowId: row("card-payment-in") },
      { kind: "pairTransfer", hiddenRowId: row("chase-venmo-transfer-in"), countedRowId: row("venmo-transfer-out") },
      { kind: "notPayback", paymentRowId: row("venmo-jordan-gift") },
      { kind: "review", rowId: row("whole-foods") },
    ];
    for (const c of changes) {
      const result = await change(db, user.id, "user", c);
      if (!result.ok) throw new Error(`seed: ${c.kind} refused: ${result.error}`);
    }
    console.log(`Loaded the made-up December into ${email}`);
  }
} finally {
  await close();
}
