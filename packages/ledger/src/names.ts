/** A merchant's name as the bank writes it, compared without case or extra spaces ("LILIA " is Lilia). */
export const sameName = (a: string, b: string) => nameKey(a) === nameKey(b);

/** A name as `sameName` compares it: one key per name, case and extra spaces aside ("SAM  P" is "sam p"). */
export const nameKey = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase();
