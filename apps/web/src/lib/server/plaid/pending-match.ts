/**
 * Which pending row a posted row replaced, when the bank doesn't say (E3, E4).
 * Pure: the plan's fixed rule, nothing guessed.
 *
 * A pending row matches a posted row when they're on the same account, from the
 * same merchant, the posted row's day is 0 to 5 days after the pending row's,
 * and the posted amount is the pending amount up to 35% more (a tip), same sign.
 * Tab pairs them only when the match is unique both ways: the posted row has
 * exactly one candidate, and that pending row has no other posted candidate.
 * Anything else is a tie, and ties go to you (rule 5).
 */

export interface MatchRow {
  id: string;
  accountId: string;
  merchant: string | null;
  /** YYYY-MM-DD: when you bought it if the bank says, else when it posted. */
  day: string;
  /** Integer cents, money out negative. */
  amountCents: number;
}

const DAY_MS = 86_400_000;
const daysBetween = (from: string, to: string) => (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS;
const sameMerchant = (a: string | null, b: string | null) => !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();

export function matches(pending: MatchRow, posted: MatchRow): boolean {
  return sameMerchant(pending.merchant, posted.merchant) && couldPostAs(pending, posted);
}

/**
 * The rule's test without the merchant's words: the same account, 0 to 5 days after, the same way, the pending amount
 * up to 35% more. What a pending row you paired could have posted as when the bank's words changed on the way (D15).
 */
export function couldPostAs(pending: Omit<MatchRow, "merchant" | "id">, posted: Omit<MatchRow, "merchant" | "id">): boolean {
  if (pending.accountId !== posted.accountId) return false;
  const days = daysBetween(pending.day, posted.day);
  if (days < 0 || days > 5) return false;
  if (pending.amountCents === 0 || Math.sign(pending.amountCents) !== Math.sign(posted.amountCents)) return false;
  const from = Math.abs(pending.amountCents);
  const to = Math.abs(posted.amountCents);
  // Whole cents only: to ≤ from × 1.35 is 100·to ≤ 135·from.
  return to >= from && 100 * to <= 135 * from;
}

export interface PendingMatches {
  /** Posted row id → the one pending row it replaced. */
  paired: Map<string, string>;
  /** Posted row id → every pending row that could be it (two or more, or one another posted row also matches): you pick. */
  ask: Map<string, string[]>;
}

export function matchPending(pendingRows: MatchRow[], postedRows: MatchRow[]): PendingMatches {
  const candidates = new Map(postedRows.map((p) => [p.id, pendingRows.filter((q) => matches(q, p)).map((q) => q.id)]));
  const claims = new Map<string, number>();
  for (const ids of candidates.values()) for (const id of ids) claims.set(id, (claims.get(id) ?? 0) + 1);

  const paired = new Map<string, string>();
  const ask = new Map<string, string[]>();
  for (const [postedId, ids] of candidates) {
    const [only] = ids;
    if (ids.length === 1 && only !== undefined && claims.get(only) === 1) paired.set(postedId, only);
    else if (ids.length > 0) ask.set(postedId, ids);
  }
  return { paired, ask };
}
