import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { Term } from "@/components/info-tip";
import { Money } from "@/components/money";
import { PageHeader } from "@/components/page-header";
import { formatDay, yearIn } from "@/lib/dates";
import type { PersonItem } from "@/lib/labels/sheets";
import { formatCents } from "@/lib/money";
import { personScreen } from "@/lib/server/labels/sheets";

export const metadata: Metadata = { title: "Person · Tab" };

/**
 * One person's card, all time: paid for them, paid back, on me (shown for
 * interest, already your spend) and what they owe you today, with the line
 * that adds it up. Below: every share and payback with them, newest first.
 */
export default async function PersonPage({ params }: { params: Promise<{ personId: string }> }) {
  const { personId } = await params;
  const sheet = await personScreen(personId);
  if (!sheet) notFound();
  const { card, name } = sheet;
  const first = name.split(" ")[0] ?? name;
  const here = `/people/${personId}`;
  // The clock, read once here: days in this year show without it.
  const year = yearIn(new Date());
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={name} back={{ href: "/people", label: "People" }} />

      <section data-testid="person-card" className="flex flex-col gap-4 rounded-xl border bg-card p-4">
        <dl className="grid grid-cols-2 gap-4">
          <Figure label={<Term name="paidForOthers" label={`Paid for ${first}`} />} cents={card.paidFor} hint="all time" testId="card-paid-for" />
          <Figure label={<Term name="paidBack" />} cents={card.paidBack} testId="card-paid-back" />
          <Figure label={<Term name="onMe" />} cents={card.onMe} hint="now your spend" testId="card-on-me" />
          <Figure label={<Term name="owedToYou" label="Owes you today" />} cents={card.owesYou} strong testId="card-owes-you" />
        </dl>
        <p data-testid="card-sum" className="text-caption text-muted-foreground tabular-nums">
          {formatCents(card.paidFor)} − {formatCents(card.paidBack)} = {formatCents(card.owesYou)} owed.
          {card.onMe > 0 && ` The ${formatCents(card.onMe)} on me is shown for interest; it's already in your spend, not in paid for ${first}.`}
        </p>
      </section>

      <section aria-labelledby="history" className="flex flex-col gap-2">
        <h2 id="history" className="px-1 text-caption font-medium text-muted-foreground">
          With {first}, newest first
        </h2>
        {sheet.items.length === 0 ? (
          <p className="rounded-xl border bg-card p-4 text-muted-foreground">Nothing with {first} yet.</p>
        ) : (
          <ul className="divide-y overflow-hidden rounded-xl border bg-card">
            {sheet.items.map((item) => (
              <li key={item.key} data-testid="person-item" data-kind={item.kind}>
                <Item item={item} personId={personId} back={here} year={year} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function Figure({ label, cents, hint, strong, testId }: { label: React.ReactNode; cents: number; hint?: string; strong?: boolean; testId: string }) {
  return (
    <div data-testid={testId} className="flex flex-col gap-0.5">
      <dt className="text-caption text-muted-foreground">{label}</dt>
      <dd className="flex flex-col">
        <Money cents={cents} className={strong && cents > 0 ? "text-title font-semibold text-attention" : "text-title font-semibold"} />
        {hint && <span className="text-caption text-muted-foreground">{hint}</span>}
      </dd>
    </div>
  );
}

function Item({ item, personId, back, year }: { item: PersonItem; personId: string; back: string; year: string }) {
  const q = `?back=${encodeURIComponent(back)}`;
  const line = (href: string | null, title: string, sub: string, amount: React.ReactNode) => {
    const body = (
      <>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate font-medium">{title}</span>
          <span className="text-caption text-muted-foreground">{sub}</span>
        </span>
        {amount}
      </>
    );
    const cls = "flex min-h-14 items-center gap-3 px-4 py-2";
    return href ? (
      <Link href={href} className={`${cls} transition-colors hover:bg-accent`}>
        {body}
      </Link>
    ) : (
      <div className={cls}>{body}</div>
    );
  };
  switch (item.kind) {
    case "share":
      return line(
        `/activity/${item.row.id}/share/${personId}${q}`,
        item.row.name,
        `${formatDay(item.date, year)} · their share${item.open === 0 ? " · settled" : item.open < item.amount ? ` · ${formatCents(item.open)} open` : ""}`,
        <span className="flex flex-col items-end">
          <Money cents={item.amount} className="font-medium" />
          <span className="text-caption text-muted-foreground">paid for them</span>
        </span>,
      );
    case "startingBalance":
      return line(
        null,
        "Starting balance",
        `${formatDay(item.date, year)} · from before Tab${item.open === 0 ? " · settled" : ""}`,
        <Money cents={item.amount} className="font-medium" />,
      );
    case "link":
      return line(
        `/activity/${item.payment.id}/link${q}`,
        `${item.payment.name} · ${item.payment.account}`,
        `${formatDay(item.date, year)} · for ${item.what}`,
        <span className="flex flex-col items-end">
          <Money cents={item.amount} className="font-medium text-positive" />
          <span className="text-caption text-muted-foreground">paid back</span>
        </span>,
      );
    case "cash":
    case "onMe":
      return line(
        item.rowId ? `/activity/${item.rowId}/share/${personId}${q}` : null,
        item.kind === "cash" ? "Paid in cash" : "On me",
        `${formatDay(item.date, year)} · for ${item.what}`,
        <span className="flex flex-col items-end">
          <Money cents={item.amount} className="font-medium" />
          <span className="text-caption text-muted-foreground">{item.kind === "cash" ? "paid back" : "now your spend"}</span>
        </span>,
      );
  }
}
