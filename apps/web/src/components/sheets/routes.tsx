import "server-only";

import { RowSummary } from "@/components/sheets/parts";
import { LinkSheet } from "@/components/sheets/link-sheet";
import { PairSheet } from "@/components/sheets/pair-sheet";
import { RefundSheet } from "@/components/sheets/refund-sheet";
import { ShareSheet } from "@/components/sheets/share-sheet";
import { SplitSheet } from "@/components/sheets/split-sheet";
import { backHref } from "@/lib/back";
import { yearIn } from "@/lib/dates";
import { calendarNow } from "@/lib/server/clock";
import { firstName } from "@/lib/tab/review";
import { fromWords, linkTitle } from "@/lib/labels/waiting-words";
import { linkScreen, pairScreen, refundScreen, shareScreen, splitScreen } from "@/lib/server/labels/sheets";

/**
 * Split, Link, a share, Refund of which charge and Same money as, read for the signed-in user: a title, where Back
 * goes and the sheet itself. The same content shows as a page (opened by its
 * address) or as a sheet over the screen you opened it from (bottom sheet on a
 * phone, side panel on a laptop: `@sheet`, Next's intercepting routes).
 */
export interface SheetRouteContent {
  title: string;
  back: string;
  body: React.ReactNode;
}

type Query = { back?: string | string[]; person?: string | string[] };

// The clock, read once per request: days in this year show without it.
const thisYear = () => yearIn(calendarNow());

export async function splitRoute(rowId: string, query: Query): Promise<SheetRouteContent | null> {
  const screen = await splitScreen(rowId);
  if (!screen) return null;
  const year = thisYear();
  return {
    title: "Split",
    back: backHref(query.back, `/activity/${rowId}`),
    body: (
      <>
        <RowSummary row={screen.sheet.row} year={year} />
        <SplitSheet sheet={screen.sheet} people={screen.people} />
      </>
    ),
  };
}

export async function linkRoute(rowId: string, query: Query): Promise<SheetRouteContent | null> {
  const screen = await linkScreen(rowId);
  if (!screen) return null;
  const year = thisYear();
  const { sheet } = screen;
  const row = sheet.row;
  // Money in that can pay someone back is titled by what it is: "What was Sam's $20.00 for?", what's still to link
  // (all of it, once every dollar is linked), by who sent it when Tab knows them; where it came from under it.
  const paysBack = row.amount > 0 && row.type !== "Refund" && !sheet.refundOf && (row.type !== "Transfer" || sheet.canPayBack);
  const person = screen.match ? screen.people.find((p) => p.id === screen.match?.person) : undefined;
  const first = person ? firstName(person.name) : null;
  const left = sheet.left ?? 0;
  return {
    title: paysBack ? linkTitle(left > 0 ? left : row.amount, first) : "Link",
    back: backHref(query.back, `/activity/${rowId}`),
    body: (
      <>
        {paysBack && first ? (
          <p data-testid="link-from" className="-mt-2 text-caption text-muted-foreground">
            {fromWords({ amount: row.amount, left: left > 0 ? left : row.amount, account: row.account, date: row.date, ...(row.note ? { note: row.note } : {}) }, first, year)}
          </p>
        ) : (
          <RowSummary row={row} year={year} />
        )}
        <LinkSheet sheet={sheet} sentAs={screen.sentAs} isName={screen.isName} match={screen.match} balances={screen.balances} people={screen.people} purchases={screen.purchases} owed={screen.owed} />
      </>
    ),
  };
}

export async function shareRoute(rowId: string, personId: string, query: Query): Promise<SheetRouteContent | null> {
  const sheet = await shareScreen(rowId, personId);
  if (!sheet) return null;
  const year = thisYear();
  return {
    title: `${sheet.share.name}'s share`,
    back: backHref(query.back, `/activity/${rowId}`),
    body: (
      <>
        <RowSummary row={sheet.row} year={year} />
        <ShareSheet year={year} sheet={sheet} />
      </>
    ),
  };
}

export async function refundRoute(rowId: string, query: Query): Promise<SheetRouteContent | null> {
  const choices = await refundScreen(rowId);
  if (!choices) return null;
  const year = thisYear();
  return {
    title: "Refund of which charge?",
    back: backHref(query.back, `/activity/${rowId}`),
    body: (
      <>
        <RowSummary row={choices.refund} year={year} />
        <RefundSheet choices={choices} year={year} />
      </>
    ),
  };
}

export async function pairRoute(rowId: string, query: Query): Promise<SheetRouteContent | null> {
  const screen = await pairScreen(rowId);
  if (!screen) return null;
  const year = thisYear();
  return {
    title: "Same money as…",
    back: backHref(query.back, `/activity/${rowId}`),
    body: (
      <>
        <RowSummary row={screen.row} year={year} />
        <PairSheet screen={screen} year={year} />
      </>
    ),
  };
}
