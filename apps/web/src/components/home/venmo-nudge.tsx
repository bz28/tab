import Link from "next/link";

import type { Owing } from "@/lib/tab/home";
import { REQUEST_NOTE, venmoRequestUrl } from "@/lib/venmo";

/**
 * Under Home's Owed to you: one quiet line for everyone who owes you but can't get a Remind yet (no Venmo username
 * saved, the same test Remind uses: `venmoRequestUrl`). It opens the first of them's page, in the list's order, with
 * the username field open; once theirs is saved, the line moves on to the next. Everyone has one: no line.
 */
export function VenmoNudge({ owing }: { owing: Owing[] }) {
  const missing = owing.filter((p) => !venmoRequestUrl(p.venmoHandle, p.owes, REQUEST_NOTE));
  const next = missing[0];
  if (!next) return null;
  const first = next.name.split(" ")[0] ?? next.name;
  return (
    <Link
      href={`/people/${encodeURIComponent(next.person)}?venmo=1`}
      data-testid="add-venmo"
      className="hit w-fit text-caption font-medium text-link underline-offset-4 hover:underline"
    >
      {missing.length === 1 ? `Add ${first}'s Venmo username to send a reminder` : "Add Venmo usernames to send reminders"}
    </Link>
  );
}
