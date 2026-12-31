"use client";

import { Pencil } from "lucide-react";
import { useState } from "react";

import { Term } from "@/components/info-tip";
import { Avatar } from "@/components/avatar";
import { Money } from "@/components/money";
import { Button } from "@/components/ui/button";
import { formatDay } from "@/lib/dates";
import type { Change } from "@/lib/labels/changes";
import type { OpenShare, RowSheet } from "@/lib/labels/sheets";
import { centsInput, formatCents, parseCents } from "@/lib/money";
import { cn } from "@/lib/utils";

import { SheetLink } from "./sheet-link";

import { AmountInput, LooseCard, SaveBar, Section, Segments } from "./parts";
import { SaveNotice, usePreview, useSave } from "./use-change";

type ShareRef = OpenShare["share"];
type Mode = "person" | "pick" | "notPayback";
/** A ticked share, in tick order; `text` is the amount you typed (none: Tab fills it from what's left). */
type Pick = { share: ShareRef; text: string | null };

export interface Owing {
  person: string;
  name: string;
  owes: number;
  shares: OpenShare[];
}

const keyOf = (share: ShareRef) => JSON.stringify(share);

/**
 * The Link sheet, on money that came in: apply it to a person (their oldest
 * shares first), or pick purchases with amounts you can edit (filled in the
 * order you tick them), or say it's not a payback (it becomes Income).
 * "$X left" and "$X over" come from the server's preview; Save waits while
 * more is picked than came in.
 */
export function LinkSheet({ sheet, owing, focus, year }: { sheet: RowSheet; owing: Owing[]; focus: string | null; year: string }) {
  const people = [...owing].sort((a, b) => (a.person === focus ? -1 : b.person === focus ? 1 : 0));
  const [mode, setMode] = useState<Mode>("person");
  const [person, setPerson] = useState<string | null>(people[0]?.person ?? null);
  const [partText, setPartText] = useState<string | null>(null);
  const [picks, setPicks] = useState<Pick[]>([]);
  // Ticked at once; the save behind it follows (and a refusal puts it back).
  const [restIsIncome, setRestIsIncome] = useState(sheet.restIsIncome);
  const { busy, notice, save, undo } = useSave();
  const paymentRowId = sheet.row.id;

  // A save brings a new sheet from the server: start again from it.
  const sheetKey = JSON.stringify([sheet, owing]);
  const [seen, setSeen] = useState(sheetKey);
  if (seen !== sheetKey) {
    setSeen(sheetKey);
    setPicks([]);
    setPartText(null);
    setRestIsIncome(sheet.restIsIncome);
  }

  // The person picked, while they still owe something (a save can settle them): otherwise the first who does.
  const chosen = people.some((p) => p.person === person) ? person : (people[0]?.person ?? null);
  const nameOf = (share: ShareRef) => owing.flatMap((o) => o.shares).find((s) => keyOf(s.share) === keyOf(share));

  let asked: Change | string | null = null;
  if (mode === "notPayback") asked = { kind: "notPayback", paymentRowId };
  else if (mode === "person") {
    const amount = partText === null ? undefined : parseCents(partText);
    if (!chosen) asked = null;
    else if (amount === null) asked = "Type how much of it to link";
    else asked = { kind: "linkToPerson", paymentRowId, person: chosen, ...(amount === undefined ? {} : { amount }) };
  } else if (picks.length) {
    const out = [];
    for (const p of picks) {
      const amount = p.text === null ? undefined : parseCents(p.text);
      if (amount === null) {
        const s = nameOf(p.share);
        out.length = 0;
        asked = `Type an amount for ${s ? `${s.name} · ${s.what}` : "each share"}`;
        break;
      }
      out.push(amount === undefined ? { share: p.share } : { share: p.share, amount });
    }
    if (asked === null) asked = { kind: "link", paymentRowId, picks: out };
  }

  const { preview, checking } = usePreview(asked && typeof asked !== "string" ? asked : null, sheetKey);
  const pieces = preview?.ok ? preview.pieces : [];
  const shown = preview?.ok && preview.sheet ? preview.sheet : sheet;
  const pieceFor = (share: ShareRef) => pieces.find((p) => keyOf(p.share) === keyOf(share));

  const tick = (share: ShareRef) =>
    setPicks((now) => (now.some((p) => keyOf(p.share) === keyOf(share)) ? now.filter((p) => keyOf(p.share) !== keyOf(share)) : [...now, { share, text: null }]));
  const type = (share: ShareRef, text: string) =>
    setPicks((now) =>
      now.some((p) => keyOf(p.share) === keyOf(share)) ? now.map((p) => (keyOf(p.share) === keyOf(share) ? { ...p, text } : p)) : [...now, { share, text }],
    );
  /** "Change one piece by hand": the person's pieces become picks you can edit, each at its amount. */
  const editPieces = () => {
    setPicks(pieces.map((p) => ({ share: p.share, text: centsInput(p.amount) })));
    setMode("pick");
  };

  const error = typeof asked === "string" ? asked : preview && !preview.ok ? preview.error : null;
  const canSave = !busy && !checking && !error && !!asked && typeof asked !== "string" && !!preview?.ok && preview.changed;
  const onSave = () => {
    if (!asked || typeof asked === "string") return;
    void save(asked, asked.kind === "notPayback" ? "Counted as income" : "Linked");
  };

  if (sheet.row.amount <= 0) {
    return (
      <p className="rounded-xl border bg-card p-4 text-muted-foreground">
        Only money that came in can be linked.{" "}
        <SheetLink href={`/activity/${paymentRowId}/split`} className="hit font-medium text-link">
          Split this instead
        </SheetLink>
      </p>
    );
  }

  // What came loose stays in view whatever this row is now, with where to relink it.
  const flags = sheet.loose.map((item) => <LooseCard key={item.words} item={item} onHandled={(flag) => void save({ kind: "dismissLoose", rowId: flag.rowId, item: flag.item }, "Marked handled")} />);
  if (sheet.refundOf || sheet.row.type === "Refund") {
    // A refund lowers its charge (and everyone's share of it); it isn't someone paying you back.
    return (
      <fieldset disabled={busy} aria-busy={busy} className="flex min-w-0 flex-col gap-6">
        {flags}
        <p className="rounded-xl border bg-card p-4 text-muted-foreground">
        This is a refund: it lowers its charge, and everyone&apos;s share of it, so it can&apos;t pay anyone back.
        {sheet.refundOf && (
          <>
            {" "}
            <SheetLink href={`/activity/${sheet.refundOf}/split`} className="hit font-medium text-link">
              See the charge
            </SheetLink>
          </>
        )}
        </p>
        <SaveNotice notice={notice} onUndo={(id) => void undo(id)} />
      </fieldset>
    );
  }
  if (sheet.row.type === "Transfer" && !sheet.canPayBack) {
    // A transfer (often one side of the same money seen twice) can't pay anyone back: the write path refuses its links.
    return (
      <fieldset disabled={busy} aria-busy={busy} className="flex min-w-0 flex-col gap-6">
        {flags}
        <p className="rounded-xl border bg-card p-4 text-muted-foreground">
          This is a <Term name="transfer" label="transfer" />, money between your accounts, so it can&apos;t pay anyone back. Change its type on the row to link it.
        </p>
        <SaveNotice notice={notice} onUndo={(id) => void undo(id)} />
      </fieldset>
    );
  }

  const left = sheet.left ?? 0;
  return (
    // Still while a save is on its way back, so no edit is lost when the saved sheet arrives.
    <fieldset disabled={busy} aria-busy={busy} className="flex min-w-0 flex-col gap-6">
      {flags}

      {sheet.linkedTo.length > 0 && (
        <Section title="Linked to">
          <ul className="divide-y border-y">
            {sheet.linkedTo.map((l) => (
              <li key={keyOf(l.share)} data-testid="linked" className="flex min-h-14 items-center gap-3 py-2">
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="font-medium">{l.name}</span>
                  <span className="truncate text-caption text-muted-foreground">{l.what}</span>
                </div>
                <Money cents={l.amount} className="font-medium" />
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => void save({ kind: "unlink", paymentRowId, share: l.share }, `Unlinked ${l.name}`)}
                  disabled={busy}
                >
                  Unlink
                </Button>
              </li>
            ))}
          </ul>
          {left > 0 && (
            <label className="tap flex min-h-10 items-center gap-3 px-1">
              <input
                type="checkbox"
                className="size-5 accent-primary"
                checked={restIsIncome}
                disabled={busy}
                onChange={(e) => {
                  const on = e.target.checked;
                  setRestIsIncome(on);
                  void save(
                    { kind: "setRestIsIncome", paymentRowId, restIsIncome: on },
                    on ? `The ${formatCents(left)} left counts as income` : `The ${formatCents(left)} left waits to be linked`,
                  ).then((result) => {
                    if (!result?.ok) setRestIsIncome(!on);
                  });
                }}
              />
              <span>Count the {formatCents(left)} left as income</span>
            </label>
          )}
        </Section>
      )}

      {left <= 0 ? (
        <p className="rounded-xl border bg-card p-4 text-muted-foreground">Every dollar of this is linked.</p>
      ) : (
        <>
          <Segments
            label="Apply it to"
            value={mode}
            onChange={setMode}
            options={[
              { value: "person", label: "A person" },
              { value: "pick", label: "Pick purchases" },
              { value: "notPayback", label: "Not a payback" },
            ]}
          />

          {mode === "person" &&
            (people.length === 0 ? (
              <p className="rounded-xl border bg-card p-4 text-muted-foreground">Nobody owes you anything right now.</p>
            ) : (
              <Section title="Who sent it (their oldest shares first)">
                <div className="flex flex-wrap gap-2">
                  {people.map((p) => (
                    <button
                      key={p.person}
                      type="button"
                      aria-pressed={chosen === p.person}
                      onClick={() => setPerson(p.person)}
                      className={cn(
                        "press flex min-h-12 items-center gap-2.5 rounded-full border py-1.5 pr-4 pl-1.5 text-left",
                        chosen === p.person ? "border-positive bg-positive-soft ring-1 ring-positive" : "border-transparent bg-card",
                      )}
                    >
                      <Avatar name={p.name} size="sm" />
                      <span className="flex flex-col">
                        <span className="font-medium">{p.name}</span>
                        <span className="text-caption text-muted-foreground">owes {formatCents(p.owes)}</span>
                      </span>
                    </button>
                  ))}
                </div>
                <div className="flex min-h-10 flex-wrap items-center gap-3 px-1">
                  <label className="tap flex items-center gap-2">
                    <input type="checkbox" className="size-5 accent-primary" checked={partText !== null} onChange={(e) => setPartText(e.target.checked ? centsInput(left) : null)} />
                    Only part of it
                  </label>
                  {partText !== null && <AmountInput label="How much to link" value={partText} onChange={setPartText} />}
                </div>
                {pieces.length > 0 && (
                  <ul aria-label="Pieces" className="divide-y border-y">
                    {pieces.map((p) => (
                      <li key={keyOf(p.share)} data-testid="piece" className="flex min-h-14 items-center gap-3 py-2">
                        <div className="flex min-w-0 flex-1 flex-col">
                          <span className="font-medium">{p.what}</span>
                          <span className="text-caption text-muted-foreground">{p.name}</span>
                        </div>
                        <Money cents={p.amount} className="font-medium" />
                      </li>
                    ))}
                  </ul>
                )}
                {pieces.length > 0 && (
                  <Button variant="ghost" className="w-fit text-link" onClick={editPieces}>
                    <Pencil aria-hidden />
                    Change an amount
                  </Button>
                )}
              </Section>
            ))}

          {mode === "pick" &&
            (people.length === 0 ? (
              <p className="rounded-xl border bg-card p-4 text-muted-foreground">Nobody owes you anything right now.</p>
            ) : (
              people.map((p) => (
                <Section key={p.person} title={p.name} aside={<span className="text-caption text-muted-foreground">owes {formatCents(p.owes)}</span>}>
                  <ul className="divide-y border-y">
                    {p.shares.map((s) => {
                      const picked = picks.find((x) => keyOf(x.share) === keyOf(s.share));
                      const filled = pieceFor(s.share);
                      return (
                        <li key={keyOf(s.share)} data-testid="open-share" className="flex min-h-14 items-center gap-3 py-2">
                          <label className="tap flex min-w-0 flex-1 items-center gap-3">
                            <input type="checkbox" className="size-5 shrink-0 accent-primary" checked={!!picked} onChange={() => tick(s.share)} />
                            <span className="flex min-w-0 flex-col">
                              <span className="truncate font-medium">{s.what}</span>
                              <span className="text-caption text-muted-foreground">
                                {formatDay(s.date, year)} · owes {formatCents(s.open)}
                              </span>
                            </span>
                          </label>
                          <AmountInput
                            label={`Amount for ${p.name} · ${s.what}`}
                            value={picked?.text ?? (picked && filled ? centsInput(filled.amount) : "")}
                            onChange={(t) => type(s.share, t)}
                          />
                        </li>
                      );
                    })}
                  </ul>
                </Section>
              ))
            ))}

          {mode === "notPayback" && (
            <p className="rounded-xl border bg-card p-4">
              It counts as <span className="font-medium">Income</span> and never touches what anyone owes you.
              {sheet.linkedTo.length > 0 && " Its links come off, and are flagged here for you."}
            </p>
          )}
        </>
      )}

      <SaveNotice notice={notice} onUndo={(id) => void undo(id)} />

      {left > 0 && (
        <SaveBar
          action={
            <Button onClick={onSave} disabled={!canSave}>
              Save
            </Button>
          }
        >
          {error ? (
            <span data-testid="link-problem" className="font-medium text-destructive">
              {error}
            </span>
          ) : checking ? (
            <span className="text-muted-foreground">Checking…</span>
          ) : mode === "notPayback" ? (
            <span>Counts as income</span>
          ) : (
            <span data-testid="link-left">
              {shown.left === 0 ? (
                "Every dollar is linked"
              ) : (
                <>
                  <Money cents={shown.left ?? 0} /> left · <Term name="xLeft" label="stays on the payment" />
                </>
              )}
            </span>
          )}
        </SaveBar>
      )}
    </fieldset>
  );
}
