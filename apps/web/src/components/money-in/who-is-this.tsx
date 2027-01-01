"use client";

import { sameName, teachesName, type PersonId } from "@tab/ledger";
import { useState } from "react";

import { Avatar } from "@/components/avatar";
import { PersonSearch, type PickerPerson } from "@/components/people/people-picker";
import { nameProblem } from "@/lib/names";

/** Who sent a payment: one of your people, or someone new by this name (added to People when the answer is saved). */
export type Sender = { person: PersonId } | { name: string };

/** How Tab knew who sent it before you said: their own name, or a name you told it they go by. */
export type SenderHow = "name" | "remembered";

/**
 * "Who is this?" on money that came in (the money-in card and the Link sheet). It shows the sender as the bank
 * wrote it ("Sam P") and who Tab takes them to be: "Sam P is Sam Park · Change" when you told it before (or just
 * now), "From Sam Park" when it's their own name. Not known: "Who is this?", a search with every one of your people
 * listed under it (in `people`'s order: the faces', `useFaceOrder`), and last "Add 'Sam P' as a new person" (type
 * another name first to add them by it).
 *
 * Only says what you picked (`onChange`): the screen's answer carries it, so on the card it's a draft like
 * everything else, and saving it teaches Tab the name (the write path remembers it with the payback).
 */
export function WhoIsThis({
  sentAs,
  isName,
  people,
  sender,
  how,
  onChange,
}: {
  /** The sender as the row names them (`party`, else the row's name). */
  sentAs: string;
  /** The row names a person (Venmo's sender, a Zelle name): offered as someone new. A bank's own words ("Mobile deposit") aren't. */
  isName: boolean;
  /** Your people in the faces' order (`useFaceOrder`): listed so before you type. */
  people: readonly PickerPerson[];
  sender: Sender | null;
  /** How Tab matched `sender` before you said (null: you picked it, or there's no match). */
  how: SenderHow | null;
  onChange: (sender: Sender) => void;
}) {
  const [changing, setChanging] = useState(false);
  const person = sender && "person" in sender ? people.find((p) => p.id === sender.person) : undefined;
  const pick = (next: Sender) => {
    setChanging(false);
    onChange(next);
  };

  if (sender && (person || "name" in sender) && !changing) {
    const ownName = person && sameName(person.name, sentAs);
    return (
      <div data-testid="who-is-this" className="flex items-center gap-3">
        {person ? <Avatar name={person.name} size="sm" /> : <Avatar name={"name" in sender ? sender.name : sentAs} size="sm" muted />}
        <p className="min-w-0 flex-1 text-pretty">
          {ownName || (person && !teachesName(people, isName ? sentAs : null, person.id) && how !== "remembered") ? (
            // Their own name, a bank's own words ("Mobile deposit"), or another person's own name: never remembered, so just who it's from.
            <>
              From <span className="font-semibold">{person.name}</span>
            </>
          ) : !person ? (
            <>
              {isName ? (
                <>
                  <span className="font-semibold">{sentAs}</span> is someone new,{" "}
                </>
              ) : (
                "From someone new, "
              )}
              <span className="font-semibold">{"name" in sender ? sender.name : ""}</span>
              <span className="block text-caption text-muted-foreground">Added to People when you save what they paid you back for.</span>
            </>
          ) : (
            <>
              <span className="font-semibold">{sentAs}</span> is <span className="font-semibold">{person.name}</span>
              {/* Not remembered yet: says when it will be. */}
              {how !== "remembered" && <span className="block text-caption text-muted-foreground">Tab remembers this when you save what they paid you back for.</span>}
            </>
          )}
        </p>
        <button
          type="button"
          onClick={() => setChanging(true)}
          aria-label={`Change who ${sentAs} is`}
          className="hit shrink-0 rounded-md text-caption font-semibold text-link underline-offset-4 outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ring"
        >
          Change
        </button>
      </div>
    );
  }

  return (
    <div data-testid="who-is-this" className="flex flex-col gap-2">
      <p className="text-pretty">
        {isName ? (
          <>
            From <span className="font-semibold">{sentAs}</span>, as the bank names them.{" "}
          </>
        ) : null}
        <span className="font-semibold">Who is this?</span>
      </p>
      <PersonSearch
        label="Find who sent it"
        people={people}
        isOn={(id) => person?.id === id}
        onPick={(id) => pick({ person: id })}
        onAdd={(name) => {
          // The write path's own rule for a new name, said here where it was typed (never first at Save).
          const problem = nameProblem(name, people.map((p) => p.name));
          if (problem) return problem;
          pick({ name: name.trim() });
          return null;
        }}
        {...(isName ? { blankName: sentAs } : {})}
        listEveryone
      />
      {changing && (
        <button type="button" onClick={() => setChanging(false)} className="hit self-start text-caption font-medium text-muted-foreground underline-offset-4 hover:underline">
          Keep {person?.name ?? (sender && "name" in sender ? sender.name : sentAs)}
        </button>
      )}
    </div>
  );
}
