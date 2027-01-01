import { Screen } from "@/components/app-shell/screen";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { CircleCheck } from "lucide-react";

import { Term } from "@/components/info-tip";
import { AllSquare } from "@/components/people/all-square";
import { DroppedFlags } from "@/components/people/dropped-flags";
import { Avatar } from "@/components/avatar";
import { HeroMoney, Money } from "@/components/money";
import { PageHeader } from "@/components/page-header";

import { formatDay, todayIn, yearIn } from "@/lib/dates";
import { calendarNow } from "@/lib/server/clock";
import type { PersonItem } from "@/lib/labels/sheets";
import { formatCents } from "@/lib/money";
import { Button } from "@/components/ui/button";
import { EditPayment, GoesBy, PersonActions, PersonButtons, PersonUnlink } from "@/components/people/person-actions";
import { PersonUnsaved } from "@/components/people/person-unsaved";
import { REQUEST_NOTE, venmoRequestUrl } from "@/lib/venmo";
import { personScreen } from "@/lib/server/labels/sheets";

export const metadata: Metadata = { title: "Person · Tab" };

/**
 * One person's card, all time: paid for them, paid back, on me (shown for
 * interest, already your spend) and what they owe you today, with the line
 * that adds it up. Below: every share and payback with them, newest first.
 */
export default async function PersonPage({
  params,
  searchParams,
}: {
  params: Promise<{ personId: string }>;
  searchParams: Promise<{ venmo?: string | string[] }>;
}) {
  const { personId } = await params;
  // Home's "Add Venmo username" lands here with the field open.
  const { venmo } = await searchParams;
  const sheet = await personScreen(personId);
  if (!sheet) notFound();
  const { card, name } = sheet;
  const first = name.split(" ")[0] ?? name;
  const here = `/people/${personId}`;
  // The clock, read once here: days in this year show without it.
  const now = calendarNow();
  const year = yearIn(now);
  const today = todayIn(now);
  const request = venmoRequestUrl(sheet.venmoHandle, card.owesYou, REQUEST_NOTE);
  // All square after a payback: only when what closed the balance (the last settlement made, of any kind) was a
  // payment linked to their shares, and then what that payment covered. Cash or on me shows the plain card.
  const closedBy = card.owesYou === 0 ? sheet.closedBy : null;
  const newest = closedBy?.kind === "link" ? sheet.items.find((i) => i.kind === "link" && i.payment.id === closedBy.paymentRowId) : undefined;
  const covered = newest?.kind === "link" ? sheet.items.filter((i) => i.kind === "link" && i.payment.id === newest.payment.id) : [];
  const facts = {
    person: personId,
    name,
    owesYou: card.owesYou,
    open: sheet.open,
    moneyIn: sheet.moneyIn,
    removable: sheet.removable,
    today,
    // A debt from before Tab is dated your start date (before you connect anything: today).
    beforeTab: sheet.startDate || today,
    venmoHandle: sheet.venmoHandle,
    goesBy: sheet.goesBy,
  };
  return (
    <Screen screen={{ screen: "shell" }}>
      <div className="flex flex-col gap-6">
        <PageHeader title={name} back={{ href: "/people", label: "People" }} />
        <PersonActions facts={facts} opened={venmo === "1" ? "venmo" : null}>
          {newest?.kind === "link" && (
            <section aria-label={`All square with ${first}`} className="flex flex-col gap-4">
              <AllSquare first={first} from={covered.reduce((sum, i) => sum + i.amount, 0)} paymentKey={`${personId}:${newest.payment.id}`} />
              <p className="text-center text-muted-foreground">
                The {formatCents(newest.payment.amount)} from {newest.payment.name} on {newest.payment.account} covered:
              </p>
              <ul data-testid="covered" className="flex flex-col gap-2.5 rounded-[20px] border bg-card p-4">
                {covered.map((item) =>
                  item.kind === "link" ? (
                    <li key={item.key} className="flex items-center gap-3">
                      <CircleCheck className="size-4.5 shrink-0 text-positive" aria-hidden />
                      <span className="min-w-0 flex-1 truncate">{item.what}</span>
                      <Money cents={item.amount} />
                    </li>
                  ) : null,
                )}
              </ul>
              <Link href={`/activity/${newest.payment.id}`} className="tap mx-auto inline-flex min-h-11 items-center text-caption font-semibold text-link">
                Undo or see history
              </Link>
            </section>
          )}

          <section data-testid="person-card" className="flex flex-col items-center gap-2 text-center">
            {!newest && (
              <>
                <Avatar name={name} size="xl" />
                <p className="font-semibold">{card.owesYou > 0 ? `${name} owes you` : card.owesYou < 0 ? `You owe ${first}` : `${first} is settled up`}</p>
                <HeroMoney cents={Math.abs(card.owesYou)} className="mt-1 text-[3.5rem]" />
              </>
            )}
            <p data-testid="card-sum" className="max-w-sm text-caption text-muted-foreground tabular-nums">
              {formatCents(card.paidFor)} − {formatCents(card.paidBack)} = {formatCents(card.owesYou)} owed.
              {card.onMe > 0 && ` The ${formatCents(card.onMe)} on me is shown for interest; it's already in your spend, not in paid for ${first}.`}
            </p>
            <dl className="mt-2 grid w-full grid-cols-2 gap-x-4 gap-y-3 rounded-[18px] border bg-card p-4 text-left sm:grid-cols-4">
              <Figure label={<Term name="paidForOthers" label={`Paid for ${first}`} />} cents={card.paidFor} hint="all time" testId="card-paid-for" />
              <Figure label={<Term name="paidBack" />} cents={card.paidBack} testId="card-paid-back" />
              <Figure label={<Term name="onMe" />} cents={card.onMe} hint="now your spend" testId="card-on-me" />
              <Figure label={<Term name="owedToYou" label="Owes you today" />} cents={card.owesYou} strong testId="card-owes-you" />
            </dl>
          </section>

          {sheet.dropped.length > 0 && <DroppedFlags flags={sheet.dropped} back={here} />}

          <PersonUnsaved personId={personId} first={first} />

          <PersonButtons />

          <GoesBy first={first} />

          {request && (
            <Button asChild size="lg" className="w-full">
              <a href={request} target="_blank" rel="noopener noreferrer" data-testid="venmo-request">
                Request {formatCents(card.owesYou)} on Venmo
              </a>
            </Button>
          )}

          <section aria-labelledby="history" className="flex flex-col gap-1">
            <h2 id="history" className="text-[0.75rem] tracking-[0.04em] text-muted-foreground uppercase">
              Why: with {first}, newest first
            </h2>
            {sheet.items.length === 0 ? (
              <p className="rounded-xl border bg-card p-4 text-muted-foreground">Nothing with {first} yet.</p>
            ) : (
              <ul className="divide-y border-y">
                {sheet.items.map((item) => (
                  <li key={item.key} data-testid="person-item" data-kind={item.kind}>
                    <Item item={item} personId={personId} name={name} back={here} year={year} />
                  </li>
                ))}
              </ul>
            )}
          </section>
        </PersonActions>
      </div>
    </Screen>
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

function Item({ item, personId, name, back, year }: { item: PersonItem; personId: string; name: string; back: string; year: string }) {
  const q = `?back=${encodeURIComponent(back)}`;
  // The why chain's dot: amber for a share still open, green for money back, grey for settled or on me.
  const open = (item.kind === "share" || item.kind === "startingBalance") && item.open > 0;
  const dot = item.kind === "link" || item.kind === "cash" || item.kind === "cashPayment" ? "bg-positive" : open ? "bg-cat-amber" : "bg-cat-gray/60";
  const line = (href: string | null, title: string, sub: string, amount: React.ReactNode) => {
    const body = (
      <>
        <span aria-hidden className={`size-2 shrink-0 rounded-full ${dot}`} />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate font-medium">{title}</span>
          <span className="text-caption text-muted-foreground">{sub}</span>
        </span>
        {amount}
      </>
    );
    const cls = "flex min-h-14 items-center gap-3 py-2";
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
      // The payment, what it's linked to, and Unlink right there (it asks first when this payback made the share).
      return (
        <div className="flex flex-wrap items-center gap-x-2">
          <div className="min-w-0 flex-1">
            {line(
              `/activity/${item.payment.id}/link${q}`,
              `${item.payment.name} · ${item.payment.account}`,
              `${formatDay(item.date, year)} · linked to ${item.what}`,
              <span className="flex flex-col items-end">
                <Money cents={item.amount} className="font-medium text-positive" />
                <span className="text-caption text-muted-foreground">paid back</span>
              </span>,
            )}
          </div>
          <PersonUnlink paymentRowId={item.payment.id} share={item.share} made={item.made} who={name} purchase={item.what} amount={formatCents(item.amount)} />
        </div>
      );
    case "loose":
      // A payback of theirs came loose: waiting for you (amber), with where to link it again.
      return (
        <div data-testid="person-loose" className="flex min-h-14 items-center gap-3 py-2">
          <span aria-hidden className="size-2 shrink-0 rounded-full bg-cat-amber" />
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="font-medium">{item.words}</span>
            <span className="text-caption text-muted-foreground">{formatDay(item.date, year)} · not counted as paid back until it&apos;s linked again</span>
          </span>
          {item.relink && (
            <Button asChild variant="ghost" size="sm" className="text-link">
              <Link href={`${item.relink}${q}`}>Relink it</Link>
            </Button>
          )}
        </div>
      );
    case "cashPayment": {
      const { payment } = item;
      const how = payment.how === "Cash" ? "Paid in cash" : `Paid by ${payment.how}`;
      return (
        <div className="flex min-h-14 items-center gap-3 py-2">
          <span aria-hidden className={`size-2 shrink-0 rounded-full ${dot}`} />
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="truncate font-medium">
              {how} · {formatCents(item.amount)} · {formatDay(item.date, year)}
              {payment.note ? ` · ${payment.note}` : ""}
            </span>
            <span className="truncate text-caption text-muted-foreground">for {item.what.join(", ")}</span>
          </span>
          <EditPayment payment={{ ...payment, amount: item.amount, shares: item.shares }} />
        </div>
      );
    }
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
