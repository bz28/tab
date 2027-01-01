"use client";

import type { PersonId } from "@tab/ledger";
import { Check, Plus, Search } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

import { Avatar } from "@/components/avatar";
import { Kbd, plainKey } from "@/components/review/parts";
import { inputClass } from "@/components/sheet";
import { nameTaken } from "@/lib/names";
import { findPeople } from "@/lib/people";
import { firstName } from "@/lib/tab/review";
import { useKeys } from "@/lib/use-now";
import { cn } from "@/lib/utils";
import { formatCount } from "@/lib/counts";

/** Faces the row shows before "See all": the people you split with most (and everyone ticked, wherever they are). */
export const FACES = 4;

export interface PickerPerson {
  id: PersonId;
  name: string;
}

/** Adding someone new: the id the write path gave them, or why it couldn't. */
export type AddResult = { ok: true; id: PersonId } | { ok: false; error: string };

/**
 * Who's in a split, the one picker every screen uses (the review card's "Who was this for?" and the Split sheet's).
 * Faces of the people you split with most, everyone ticked wherever they are in the order, and "See all N" for
 * the rest; under them a search field, "Find someone…", that finds anyone by any part of their name (case and
 * accents aside), and offers "Add 'Name' as a new person" last when the name isn't one of yours.
 *
 * It only says what was tapped: the screen decides what a tick does (a draft on the card; the Split sheet's own
 * draft until Save), and how someone new is made (`onAddNew`, through the write path).
 *
 * With `keys` (the review card, on a laptop): / goes to the search, 1–9 tick the first nine faces shown, and ↵ in
 * the search ticks the top match.
 */
export function PeoplePicker({
  heading,
  people,
  selected,
  onToggle,
  onAddNew,
  lead,
  detail,
  keys = false,
  onFacesShown,
}: {
  /** The question over the faces ("Who was this for?"). */
  heading: React.ReactNode;
  /** Everyone but you, in the order the faces show (the people you split with most first). */
  people: readonly PickerPerson[];
  selected: readonly PersonId[];
  onToggle: (id: PersonId) => void;
  onAddNew: (name: string) => Promise<AddResult>;
  /** The first face, before everyone else's: you. */
  lead: React.ReactNode;
  /** What shows under a face instead of their first name (the review card: a ticked face's share). */
  detail?: (id: PersonId) => React.ReactNode;
  keys?: boolean;
  /** How many faces show now (their number keys): the card's keys line says exactly these. */
  onFacesShown?: (count: number) => void;
}) {
  const [all, setAll] = useState(false);
  // Anyone ticked here stays on the row, so taking them out again never makes their face vanish under your thumb.
  const [kept, setKept] = useState<ReadonlySet<PersonId>>(() => new Set(selected));
  const search = useRef<HTMLInputElement>(null);

  const shown = all ? people : people.filter((p, i) => i < FACES || selected.includes(p.id) || kept.has(p.id));
  useEffect(() => onFacesShown?.(shown.length), [shown.length, onFacesShown]);

  const keep = (id: PersonId) => setKept((k) => (k.has(id) ? k : new Set([...k, id])));
  const toggle = (id: PersonId) => {
    keep(id);
    onToggle(id);
  };
  const tick = (id: PersonId) => {
    if (!selected.includes(id)) toggle(id);
    else keep(id);
  };
  const addNew = async (name: string) => {
    const result = await onAddNew(name);
    if (!result.ok) return result.error;
    tick(result.id);
    return null;
  };

  // / goes to the search; 1–9 tick the faces in the order shown (not while typing: plainKey).
  useKeys((event) => {
    if (!keys || !plainKey(event)) return;
    const digit = /^[1-9]$/.test(event.key) ? Number(event.key) - 1 : -1;
    const face = shown[digit];
    if (event.key === "/") search.current?.focus();
    else if (face) toggle(face.id);
    else return;
    event.preventDefault();
  });

  const hidden = people.length - shown.length;
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        {heading}
        {(all || hidden > 0) && (
          <button
            type="button"
            aria-expanded={all}
            onClick={() => setAll((a) => !a)}
            className="hit shrink-0 rounded-md text-caption font-semibold text-link underline-offset-4 outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ring"
          >
            {all ? "Show fewer" : `See all ${formatCount(people.length)}`}
          </button>
        )}
      </div>
      <ul
        aria-label={all ? "Everyone" : "People you split with most"}
        className={cn("flex flex-wrap gap-x-1 gap-y-3 max-md:justify-between", all && "max-h-72 overflow-y-auto overscroll-contain py-1 max-md:justify-start max-md:gap-x-2")}
      >
        <li>{lead}</li>
        {shown.map((p, i) => (
          <li key={p.id}>
            <Face name={p.name} selected={selected.includes(p.id)} keyName={keys && i < 9 ? String(i + 1) : undefined} onToggle={() => toggle(p.id)} detail={detail?.(p.id)} />
          </li>
        ))}
      </ul>
      <PersonSearch people={people} isOn={(id) => selected.includes(id)} onPick={(id, how) => (how === "tick" ? tick(id) : toggle(id))} onAdd={addNew} searchRef={search} keyHint={keys} />
    </div>
  );
}

/**
 * Finding someone: "Find someone…", the people whose name has what you typed anywhere in it (`findPeople`), each a
 * row you tap, and last, when no one has that name, "Add 'Name' as a new person". ↵ picks the top match, or adds
 * the name when no one has it. `blankName` is offered as someone new before you type (a payment's sender as the
 * bank wrote it), and what you type replaces it, so the name can be changed before adding. The search clears after
 * each pick, ready for the next name.
 *
 * `listEveryone` (where no faces show above it: "Who is this?"): before you type, every one of your people is listed,
 * in the order given (the faces' order, `useFaceOrder`), above "Add as a new person", so someone new is never the
 * only choice in sight. ↵ with nothing typed then picks no one: a choice is a tap.
 */
export function PersonSearch({
  people,
  isOn,
  onPick,
  onAdd,
  blankName,
  searchRef,
  keyHint = false,
  label = "Find someone",
  listEveryone = false,
}: {
  people: readonly PickerPerson[];
  isOn: (id: PersonId) => boolean;
  /** A tap toggles; ↵ (`tick`) only ever puts them in. */
  onPick: (id: PersonId, how: "toggle" | "tick") => void;
  /** Someone new by this name: why it couldn't be, or null. */
  onAdd: (name: string) => Promise<string | null> | string | null;
  blankName?: string;
  searchRef?: React.RefObject<HTMLInputElement | null>;
  keyHint?: boolean;
  label?: string;
  listEveryone?: boolean;
}) {
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");
  const [adding, setAdding] = useState(false);
  const listId = useId();
  const typed = query.trim() !== "";
  const everyone = listEveryone && !typed;
  const matches = everyone ? people : findPeople(people, query);
  const name = query.trim() || (blankName?.trim() ?? "");
  const offerNew = name !== "" && !nameTaken(name, people.map((p) => p.name));
  const open = typed || offerNew || (everyone && people.length > 0);

  const picked = (id: PersonId, how: "toggle" | "tick") => {
    onPick(id, how);
    setQuery("");
    setError("");
  };
  const addNew = async () => {
    if (adding) return;
    setAdding(true);
    const why = await onAdd(name);
    setAdding(false);
    if (why) return setError(why);
    setQuery("");
    setError("");
  };

  return (
    <>
      <div className="relative">
        <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
        <input
          ref={searchRef}
          type="search"
          aria-controls={open ? listId : undefined}
          aria-label={label}
          placeholder={`${label}…`}
          autoComplete="off"
          enterKeyHint="done"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setError("");
          }}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            // ↵ picks the top match, or adds the name as someone new when no one has it; never the card's ↵.
            e.preventDefault();
            if (everyone) return;
            const top = typed ? matches[0] : undefined;
            if (top) picked(top.id, "tick");
            else if (offerNew) void addNew();
          }}
          className={cn(inputClass, "pl-9")}
        />
        {keyHint && !query && (
          <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2">
            <Kbd>/</Kbd>
          </span>
        )}
      </div>
      {open && (
        <ul id={listId} aria-label={typed ? `People matching ${query.trim()}` : everyone ? "Your people" : "Someone new"} className="-mt-1 flex max-h-60 flex-col overflow-y-auto overscroll-contain">
          {matches.map((p) => {
            const on = isOn(p.id);
            return (
              <li key={p.id}>
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={on}
                  onClick={() => picked(p.id, "toggle")}
                  className="tap flex h-11 w-full items-center gap-3 rounded-md px-2 text-left outline-none hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring"
                >
                  <Avatar name={p.name} size="sm" />
                  <span className="min-w-0 flex-1 truncate">{p.name}</span>
                  {on && <Check aria-hidden className="size-4 shrink-0 text-positive" />}
                </button>
              </li>
            );
          })}
          {offerNew && (
            <li>
              <button
                type="button"
                onClick={() => void addNew()}
                aria-busy={adding}
                className="tap flex h-11 w-full items-center gap-3 rounded-md px-2 text-left font-medium outline-none hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring"
              >
                <span aria-hidden className="flex size-8 shrink-0 items-center justify-center rounded-full border-2 border-dashed border-field-edge text-muted-foreground">
                  <Plus className="size-4" />
                </span>
                <span className="min-w-0 flex-1 truncate">Add “{name}” as a new person</span>
              </button>
            </li>
          )}
        </ul>
      )}
      {error && (
        <p role="alert" className="text-caption font-medium text-destructive">
          {error}
        </p>
      )}
    </>
  );
}

/**
 * One face: tap it to put them in (or take them out). Without `onToggle` it's just a face (you, on the review card:
 * always in it). Under it, their first name (and its key on a laptop), or `detail` when the screen gives one.
 */
export function Face({
  name,
  me,
  selected,
  keyName,
  onToggle,
  detail,
}: {
  name: string;
  me?: boolean;
  selected: boolean;
  keyName?: string | undefined;
  onToggle?: () => void;
  detail?: React.ReactNode;
}) {
  const first = me ? "You" : firstName(name);
  return (
    <div className="flex w-[3.75rem] flex-col items-center gap-1.5">
      {onToggle ? (
        <button
          type="button"
          data-face
          role="checkbox"
          aria-checked={selected}
          aria-label={`${name}${keyName ? ` (${keyName})` : ""}`}
          onClick={onToggle}
          className={cn("tap press rounded-full outline-none focus-visible:ring-[3px] focus-visible:ring-ring", selected && "ring-2 ring-positive ring-offset-2 ring-offset-card")}
        >
          <Avatar name={name} me={me ?? false} size="lg" muted={!selected} />
        </button>
      ) : (
        // You're always in it: a face, not a button (nothing to press).
        <span role="img" aria-label="You, always in it" className="flex size-14 items-center justify-center rounded-full bg-primary-soft text-body font-semibold text-primary-soft-foreground">
          You
        </span>
      )}
      {detail ?? (
        // Never cut: a name too wide for the face wraps (two lines at most), and the laptop's key goes under it if it must.
        <span className={cn("line-clamp-2 max-w-[3.75rem] text-center text-caption leading-tight [overflow-wrap:anywhere]", selected ? "font-semibold" : "text-muted-foreground")}>
          {first}
          {keyName && !selected && (
            <>
              {" "}
              <Kbd>{keyName}</Kbd>
            </>
          )}
        </span>
      )}
    </div>
  );
}
