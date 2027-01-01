"use client";

import { ChevronRight, X } from "lucide-react";
import { evenShares, ME, type Share } from "@tab/ledger";
import { useEffect, useState } from "react";

import { Avatar } from "@/components/avatar";
import { Money } from "@/components/money";
import { Face, PeoplePicker, type AddResult } from "@/components/people/people-picker";
import { inSplitOrder } from "@/lib/people";
import { sessionFaces, useReviewSession } from "@/lib/tab/review-session";
import { Button } from "@/components/ui/button";
import { SplitBalance } from "@/components/split/split-balance";
import type { Change } from "@/lib/labels/changes";
import { customSplit, putOnMe, removeTyped, spreadWords, type TypedSplit } from "@/lib/labels/custom-split";
import { gapWords } from "@/lib/labels/words";
import type { RowSheet, ShareLine } from "@/lib/labels/sheets";
import { centsInput, formatCents } from "@/lib/money";
import { cn } from "@/lib/utils";

import { SheetLink } from "./sheet-link";

import { AmountInput, LooseCard, SaveBar, Section, Segments } from "./parts";
import { SaveNotice, usePreview, useSave } from "./use-change";

type Mode = "even" | "custom" | "justMe" | "notMine";

/**
 * The draft: what you're changing the split to. `remove` is "take this person out", spread the plan's way.
 * In custom, you take whatever the others leave (the rest, `customSplit`), until you type your own amount (`pinned`).
 * `spreadFrom` is the last person you took out while editing and the split they were in, so the sheet can say who
 * their share went to (from the preview of the save), until your next edit.
 */
type Draft =
  | { kind: "remove"; person: string }
  | { kind: "edit"; mode: Mode; members: string[]; amounts: Record<string, string>; pinned?: boolean; spreadFrom?: SpreadFrom | null };

/** Someone you took out, and the shares before: what "Sam Park's $40.00 spreads to…" is read against. */
interface SpreadFrom {
  person: string;
  before: Share[];
}

/** Someone you could split with: everyone but you, the people you split with most first (`splitSheetFor`). */
export interface PersonOption {
  id: string;
  name: string;
}

function modeOf(sheet: RowSheet): Mode {
  const people = sheet.shares.map((s) => s.person);
  if (people.length === 1 && people[0] === ME) return "justMe";
  if (!people.includes(ME)) return "notMine";
  return sheet.mode;
}

function savedDraft(sheet: RowSheet): Draft {
  return {
    kind: "edit",
    mode: modeOf(sheet),
    members: sheet.shares.map((s) => s.person),
    amounts: Object.fromEntries(sheet.shares.map((s) => [s.person, centsInput(s.amount)])),
  };
}

/** A custom draft as the shared model reads it (`customSplit`): yours the rest of the row unless you typed it. */
const typedOf = (draft: Extract<Draft, { kind: "edit" }>): TypedSplit => ({ members: draft.members, amounts: draft.amounts, pinned: !!draft.pinned });

/** What's on screen for an even split (or just me, or not mine), the server's own way: what Custom starts from. */
function shownAmounts(row: number, mode: Mode, members: string[]): Record<string, string> {
  const others = members.filter((p) => p !== ME);
  const people = mode === "justMe" ? [ME] : mode === "notMine" ? others : [ME, ...others];
  const shares = people.length ? evenShares(row, people) : null;
  const amounts: Record<string, string> = Object.fromEntries(members.map((p) => [p, "0.00"]));
  if (shares?.ok) for (const s of shares.value) amounts[s.person] = centsInput(s.amount);
  return amounts;
}

/** The change a draft asks for, or why it can't be asked yet. */
function changeOf(sheet: RowSheet, draft: Draft, names: Record<string, string>): Change | string {
  const rowId = sheet.row.id;
  if (draft.kind === "remove") return { kind: "removePerson", rowId, person: draft.person };
  const others = draft.members.filter((p) => p !== ME);
  switch (draft.mode) {
    case "justMe":
      return { kind: "justMe", rowId };
    case "notMine":
      return others.length ? { kind: "notMine", rowId, people: others } : "Add who it was for";
    case "even":
      return others.length ? { kind: "splitEven", rowId, people: [ME, ...others] } : { kind: "justMe", rowId };
    case "custom": {
      // Everyone you didn't leave to the rest needs an amount (yours is the rest until you type it).
      const split = customSplit(sheet.row.amount, typedOf(draft));
      if (split.missing) return `Type an amount for ${split.missing === ME ? "yourself" : (names[split.missing] ?? "everyone")}`;
      // A share has its row's sign: money out is negative.
      return { kind: "splitCustom", rowId, shares: split.shares };
    }
  }
}

/**
 * The Split sheet: who's in a row and how it's split. Even (to the cent),
 * custom amounts (starting from what's on screen; you take whatever the
 * others leave, so they add up, until you type yours), just me, or not mine.
 * Removing someone spreads their share evenly over everyone left, you
 * included, the odd cent on you; a payback that paid their share comes loose
 * and is flagged. Every saved amount comes from the server's preview.
 */
export function SplitSheet({ sheet, people: listed }: { sheet: RowSheet; people: PersonOption[] }) {
  // The faces in the order To review's sitting froze, when there is one (`sessionFaces`), so they sit where the card has them.
  const session = useReviewSession();
  const people = inSplitOrder(listed, sessionFaces(session.faces, listed.map((p) => p.id)));
  const [draft, setDraft] = useState<Draft>(() => savedDraft(sheet));
  const { busy, notice, save, undo } = useSave();
  // An amount still to type only shows as a problem once you've tried to save (never before you've typed anything).
  const [tried, setTried] = useState(false);
  // Save tapped on an untouched draft before its preview came back: act once it's back. Until then the sheet
  // holds still (no edits) and says it's checking, so the Save you tapped is the change that's saved.
  const [waiting, setWaiting] = useState(false);
  // After a save the server sends the new split; start the next draft from it.
  // (By content: a save elsewhere, like adding someone new, leaves the draft alone.)
  const sheetKey = JSON.stringify(sheet);
  const [seen, setSeen] = useState(sheetKey);
  if (seen !== sheetKey) {
    setSeen(sheetKey);
    setDraft(savedDraft(sheet));
    setTried(false);
  }
  const names: Record<string, string> = { [ME]: "You", ...Object.fromEntries(people.map((p) => [p.id, p.name])) };

  const asked = changeOf(sheet, draft, names);
  const { preview, checking } = usePreview(typeof asked === "string" ? null : asked, sheetKey);
  const shown: RowSheet = preview?.ok && preview.sheet ? preview.sheet : sheet;
  const savedPeople = new Set(sheet.shares.map((s) => s.person));

  // The lines to show: in a removal, the split it would leave; otherwise the draft's people.
  const members = draft.kind === "remove" ? shown.shares.map((s) => s.person) : draft.members;
  const mode = draft.kind === "remove" ? modeOf(shown) : draft.mode;
  const lineOf = (person: string): ShareLine | undefined => shown.shares.find((s) => s.person === person);

  /** Edits start from what's on screen (after a removal, the split it leaves). */
  const editing = (): Extract<Draft, { kind: "edit" }> =>
    draft.kind === "edit"
      ? { ...draft, spreadFrom: null }
      : {
          kind: "edit",
          mode,
          members,
          amounts: Object.fromEntries(shown.shares.map((s) => [s.person, centsInput(s.amount)])),
        };
  // Unchanged from what's saved: the same change asked ("60" and "60.00" are the same amount).
  const pristine = JSON.stringify(changeOf(sheet, draft, {})) === JSON.stringify(changeOf(sheet, savedDraft(sheet), {}));

  const setMode = (next: Mode) => {
    const base = editing();
    const withMe = next === "notMine" ? base.members.filter((p) => p !== ME) : base.members.includes(ME) ? base.members : [ME, ...base.members];
    const members = next === "justMe" ? [ME] : withMe;
    // Custom starts from the amounts on screen (an even split's, to the cent), and you take the rest from there.
    const amounts = next === "custom" && base.mode !== "custom" ? shownAmounts(sheet.row.amount, base.mode, members) : base.amounts;
    setDraft({ ...base, mode: next, members, amounts, pinned: next === "custom" && base.mode === "custom" && !!base.pinned });
  };
  const remove = (person: string) => {
    // From the saved split, removing someone is the plan's rule: their share spreads evenly over everyone left.
    if (pristine && savedPeople.has(person) && mode !== "notMine") return setDraft({ kind: "remove", person });
    const base = editing();
    const left = base.members.filter((p) => p !== person);
    if (base.mode === "custom") {
      // The save's own rule on the amounts you're editing (`sharesWithout`), and who it went to, said before you save.
      const out = removeTyped(sheet.row.amount, typedOf(base), person);
      if (out) return setDraft({ ...base, members: [...out.typed.members], amounts: { ...out.typed.amounts }, spreadFrom: { person, before: out.before } });
    }
    // Even (or not mine): everyone left re-splits; the split they were in is the one this draft asks for.
    const asking = changeOf(sheet, base, {});
    const before = typeof asking === "string" ? null : askedShares(sheet.row.amount, asking);
    setDraft({ ...base, members: left, mode: left.some((p) => p !== ME) ? base.mode : "justMe", spreadFrom: before ? { person, before } : null });
  };
  const add = (person: string) => {
    const base = editing();
    if (base.members.includes(person)) return;
    const mode = base.mode === "justMe" ? "even" : base.mode;
    setDraft({ ...base, mode, members: [...base.members, person], amounts: { ...base.amounts, [person]: base.amounts[person] ?? "" } });
  };
  const setAmount = (person: string, text: string) => {
    const base = editing();
    // Typing your own amount stops you taking the rest: then what's left shows as left to place (with Put it on me).
    setDraft({ ...base, amounts: { ...base.amounts, [person]: text }, pinned: base.pinned || person === ME });
  };
  // Someone new is saved at once (with Undo); putting them in the split is part of this sheet's draft, like any tick.
  // Why it couldn't is said once, under the search where you tapped Add (`errorHere`).
  const addNew = async (name: string): Promise<AddResult> => {
    const result = await save({ kind: "createPerson", name }, `Added ${name}`, { errorHere: true });
    if (!result.ok) return { ok: false, error: result.error };
    const slot = result.entry?.patches[0]?.slot;
    return slot?.k === "person" ? { ok: true, id: slot.id } : { ok: false, error: "Added, but it couldn't be read back. Reload to see them." };
  };

  // Nothing is called wrong before you tap Save. Custom amounts show what's left to place (or over) under them as
  // you type (`SplitBalance`); after Save, that (or what's still missing) is the error here too.
  const split = draft.kind === "edit" && draft.mode === "custom" ? customSplit(sheet.row.amount, typedOf(draft)) : null;
  const gap = split && split.left !== 0 ? gapWords(split.left, split.left > 0) : null;
  const problem = typeof asked === "string" ? asked : (gap ?? (preview && !preview.ok ? preview.error : null));
  const error = tried ? problem : null;
  const help = !tried && !gap && typeof asked !== "string" ? problem : null;
  // The sentence under the lines: who a removed person's share goes to, from the split it leaves (the server's
  // preview of the save itself, or the save's own rule on the amounts you're editing).
  const from: SpreadFrom | null = draft.kind === "remove" ? { person: draft.person, before: sheet.shares } : (draft.spreadFrom ?? null);
  const spread = from && !checking && preview?.ok && preview.sheet ? spreadWords(from.person, from.before, preview.sheet.shares, names) : null;
  const onSave = () => {
    setTried(true);
    // Missing amounts and a gap are on screen now. Once the preview is back it decides whether there's anything
    // to save (an unreviewed row's unchanged split still saves: it marks the row reviewed). While it's still
    // checking, an untouched draft waits; an edited one saves, and the write path says why if it can't.
    if (checking && pristine) return setWaiting(true);
    if (busy || typeof asked === "string" || (!checking && preview && (!preview.ok || !preview.changed))) return;
    const words = asked.kind === "removePerson" ? `Removed ${names[asked.person] ?? "them"}` : "Split saved";
    // The server sends the saved split back (router.refresh), and the next draft starts from it.
    void save(asked, words);
  };
  useEffect(() => {
    if (!waiting || checking) return;
    // The preview has just come back: the Save you tapped runs now, with what it says.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setWaiting(false);
    onSave();
    // Only when the preview lands; onSave is fresh each render and reads the latest preview.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waiting, checking]);


  const flags = sheet.loose.map((item) => <LooseCard key={item.key} item={item} back={`/activity/${sheet.row.id}/split`} onHandled={(flag) => {
      if (flag.handled) void save(flag.handled, "Marked handled", { undo: !flag.dropped });
    }} />);
  // Rows with nothing to split say why; what came loose stays in view either way.
  const why = sheet.refundOf ? (
    <p className="rounded-xl border bg-card p-4 text-muted-foreground">
      A refund is split the way its charge is.{" "}
      <SheetLink href={`/activity/${sheet.refundOf}/split`} className="font-medium text-link">
        Split the charge instead
      </SheetLink>
    </p>
  ) : sheet.row.type === "Transfer" ? (
    <p data-testid="split-transfer" className="rounded-xl border bg-card p-4 text-muted-foreground">
      This is a transfer, money between your accounts, so there&apos;s nothing to split. Change its type on the row first.
    </p>
  ) : sheet.row.amount > 0 ? (
    <p className="rounded-xl border bg-card p-4 text-muted-foreground">
      This is money in, so there&apos;s nothing to split.{" "}
      <SheetLink href={`/activity/${sheet.row.id}/link`} className="font-medium text-link">
        Link it to what people owe
      </SheetLink>
    </p>
  ) : null;
  if (why) {
    return (
      <fieldset disabled={busy || waiting} aria-busy={busy || waiting} className="flex min-w-0 flex-col gap-6">
        {flags}
        {why}
        <SaveNotice notice={notice} onUndo={(id) => void undo(id)} />
      </fieldset>
    );
  }

  const coming = preview?.ok && preview.sheet ? preview.sheet.loose.filter((l) => !sheet.loose.some((s) => s.key === l.key)) : [];

  return (
    // Still while a save is on its way back, so no edit is lost when the saved sheet arrives.
    <fieldset disabled={busy || waiting} aria-busy={busy || waiting} className="flex min-w-0 flex-col gap-6">
      {flags}

      <PeoplePicker
        heading={<h2 className="hero text-[1.875rem] leading-tight">Who was this for?</h2>}
        people={people}
        selected={members.filter((p) => p !== ME)}
        onToggle={(person) => (members.includes(person) ? remove(person) : add(person))}
        onAddNew={addNew}
        lead={<Face name="You" me selected={members.includes(ME)} onToggle={() => setMode(members.includes(ME) ? "notMine" : mode === "notMine" ? "even" : mode)} />}
      />

      <Segments
        label="How it's split"
        value={mode}
        onChange={setMode}
        options={[
          { value: "even", label: "Even" },
          { value: "custom", label: "Custom" },
          { value: "justMe", label: "Just me" },
          { value: "notMine", label: "Not mine" },
        ]}
      />

      <Section title={mode === "notMine" ? "Who it was for" : "Who's in it"}>
        <ul className="divide-y border-y">
          {members.map((person) => {
            const line = lineOf(person);
            const saved = sheet.shares.find((s) => s.person === person);
            return (
              <li key={person} data-testid="split-line" data-person={person} className="flex min-h-14 items-center gap-3 py-2">
                <Avatar name={names[person] ?? ""} me={person === ME} size="sm" />
                <div className="flex min-w-0 flex-1 flex-col">
                  {saved && person !== ME ? (
                    <SheetLink href={`/activity/${sheet.row.id}/share/${person}`} className="hit flex min-w-0 items-center gap-1 font-medium">
                      <span className="truncate">{names[person]}</span>
                      <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                    </SheetLink>
                  ) : (
                    <span className="truncate font-medium">{names[person]}</span>
                  )}
                  <span className="text-caption text-muted-foreground">
                    {person === ME && split?.rest ? "the rest" : shareLineStatus(person, line)}
                  </span>
                </div>
                {split && draft.kind === "edit" ? (
                  <AmountInput
                    label={person === ME ? "Your share" : `${names[person]}'s share`}
                    value={person === ME && split.rest ? centsInput(split.shares.find((s) => s.person === ME)?.amount ?? 0) : (draft.amounts[person] ?? "")}
                    onChange={(t) => setAmount(person, t)}
                  />
                ) : (
                  <Money cents={line?.amount ?? 0} className={cn("font-medium", !line && "text-muted-foreground")} />
                )}
                {person !== ME && (
                  <Button variant="ghost" size="icon" aria-label={`Remove ${names[person]}`} onClick={() => remove(person)}>
                    <X aria-hidden />
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
        {split && draft.kind === "edit" && (
          <SplitBalance row={sheet.row.amount} split={split} tried={tried} onPutOnMe={() => setDraft({ ...editing(), ...putOnMe(typedOf(draft)), members: draft.members })} />
        )}
        {spread && (
          <p data-testid="split-spread" className="px-1 text-caption text-muted-foreground">
            {spread}
          </p>
        )}
        {/* Only from a fresh preview, so it never describes the split you just left. */}
        {mode === "even" && !checking && preview?.ok && preview.sheet && <OddCent row={sheet.row.amount} shares={preview.sheet.shares} names={names} />}
      </Section>

      {coming.map((item) => (
        <p key={item.key} className="rounded-xl bg-attention-soft p-3 text-caption text-attention">
          When you save: {item.words}. You can relink it after.
        </p>
      ))}

      <SaveNotice notice={notice} onUndo={(id) => void undo(id)} />

      <SaveBar
        action={
          // Never greyed out: tapping it with something missing says what (busy only while a save is on its way).
          <Button size="lg" onClick={onSave} disabled={busy}>
            Save split
          </Button>
        }
      >
        {waiting ? (
          <span className="text-muted-foreground">Checking…</span>
        ) : error ? (
          <span data-testid="split-problem" className="font-medium text-destructive">
            {error}
          </span>
        ) : help ? (
          <span data-testid="split-help" className="text-muted-foreground">
            {help}
          </span>
        ) : !pristine ? (
          // One save model, said the same way as To review's: what you change here waits for Save split.
          <span data-testid="split-state" className="font-medium text-attention">
            Not saved yet
          </span>
        ) : tried && preview?.ok && !preview.changed && !checking ? (
          <span data-testid="split-state" className="text-muted-foreground">
            Nothing changed to save
          </span>
        ) : null}
      </SaveBar>
    </fieldset>
  );
}

/** The shares a change asks for, worked out the server's way (`evenShares`), for saying who a removed share went to. */
function askedShares(row: number, change: Change): Share[] | null {
  switch (change.kind) {
    case "splitEven":
    case "notMine": {
      const shares = evenShares(row, change.people);
      return shares.ok ? shares.value : null;
    }
    case "splitCustom":
      return change.shares;
    case "justMe":
      return [{ person: ME, amount: row }];
    default:
      return null;
  }
}

export function shareLineStatus(person: string, line: ShareLine | undefined): string {
  if (!line) return "not in it yet";
  if (person === ME) return "your spend";
  if (line.owed === 0) return "owes nothing";
  if (line.open === 0) {
    // From how it was settled, as the row screen says it: on me is never "paid back".
    const onMe = line.settled.filter((s) => s.kind === "onMe").reduce((sum, s) => sum + s.amount, 0);
    const back = line.settled.filter((s) => s.kind !== "onMe").reduce((sum, s) => sum + s.amount, 0);
    return onMe === 0 ? "paid back" : back === 0 ? "on me" : `paid back ${formatCents(back)} · ${formatCents(onMe)} on me`;
  }
  return line.settled.length ? `owes ${formatCents(line.open)} more` : "owes you";
}

const counts = ["", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];

/**
 * An even split that doesn't go evenly, said out loud: "$200.00 doesn't split
 * into three evenly, so Sam's share is a cent less." The shares (from the
 * server's preview) already hand out every cent; this only names who got the
 * odd one.
 */
export function OddCent({ row, shares, names }: { row: number; shares: ShareLine[]; names: Record<string, string> }) {
  const amounts = shares.map((s) => Math.abs(s.amount));
  const high = Math.max(...amounts);
  const low = Math.min(...amounts);
  // Only an even split's odd cent: shares a cent apart, never a custom split's different amounts.
  if (shares.length < 2 || high - low !== 1) return null;
  const lows = shares.filter((s) => Math.abs(s.amount) === low);
  const highs = shares.filter((s) => Math.abs(s.amount) === high);
  // Name the smaller group: "Sam's share is a cent less" rather than "You and Alex's shares are a cent more".
  const [named, word] = lows.length <= highs.length ? [lows, "less"] : [highs, "more"];
  const who = named.map((s) => (s.person === ME ? "your" : `${(names[s.person] ?? "").split(" ")[0]}'s`));
  const list = who.length === 1 ? who[0] : `${who.slice(0, -1).join(", ")} and ${who.at(-1)}`;
  const shareWord = named.length === 1 ? "share is" : "shares are";
  const sentence = `${formatCents(Math.abs(row))} doesn't split into ${counts[shares.length] ?? shares.length} evenly, so ${list} ${shareWord} a cent ${word}.`;
  return (
    <p data-testid="odd-cent" className="rounded-xl border border-dashed bg-card px-3 py-2.5 text-caption text-pretty text-muted-foreground">
      {sentence.charAt(0).toUpperCase() + sentence.slice(1)}
    </p>
  );
}
