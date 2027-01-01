"use client";

import { Check, ChevronDown } from "lucide-react";
import { useState } from "react";

import { categoryColorClass } from "@/components/category-dot";
import { Field, inputClass, Sheet } from "@/components/sheet";
import { Button } from "@/components/ui/button";
import type { Change } from "@/lib/labels/changes";
import { archiveLandsIn } from "@/lib/labels/plan-parts";
import { categoryColors, type Category, type CategoryColor } from "@/lib/labels/state";
import { bankWords } from "@/lib/labels/words";
import { useTabStore, useTabView } from "@/lib/tab/store";
import { activeCategories } from "@/lib/tab/views";
import { cn } from "@/lib/utils";
import { countOf, formatCount } from "@/lib/counts";

/** Create a category, or change one: name, color, where it sits, merge, archive. */
export function CategorySheet({
  editing,
  counts,
  onClose,
  start = "top",
}: {
  editing: Category | "new" | null;
  counts: Record<string, number>;
  onClose: () => void;
  /** Where it opens: at the top (the name ready to type in with "name"), or on Merge or archive ("more"). */
  start?: "top" | "name" | "more";
}) {
  const title = editing === "new" ? "New category" : editing ? editing.name : "";
  return (
    <Sheet open={editing !== null} onOpenChange={(open) => !open && onClose()} title={title}>
      {editing && (
        <CategoryForm key={editing === "new" ? "new" : editing.id} editing={editing} counts={counts} onClose={onClose} start={start} />
      )}
    </Sheet>
  );
}

/** "1 payment", "3 payments". */
export const paymentsWord = (n: number) => countOf(n, "payment");

type Where = "save" | "merge" | "archive";

/** What a merge moves, in words: "Its 2 payments and the category under it move there, and Travel goes away." */
function mergeHint(name: string, payments: number, under: number): string {
  const moving = [payments > 0 && `its ${paymentsWord(payments)}`, under > 0 && `the ${under === 1 ? "category" : countOf(under, "category", "categories")} under it`].filter(Boolean);
  if (moving.length === 0) return `It has no payments, so nothing moves; ${name} goes away. You can undo it.`;
  const what = moving.join(" and ");
  const verb = payments === 1 && under === 0 ? "moves" : "move";
  return `${what.charAt(0).toUpperCase()}${what.slice(1)} ${verb} there, and ${name} goes away. You can undo it.`;
}

function CategoryForm({ editing, counts, onClose, start }: { editing: Category | "new"; counts: Record<string, number>; onClose: () => void; start: "top" | "name" | "more" }) {
  const { state } = useTabView();
  const [saving, setSaving] = useState(false);
  const store = useTabStore();
  const existing = editing === "new" ? null : editing;
  const [name, setName] = useState(existing?.name ?? "");
  const [color, setColor] = useState<CategoryColor>(existing?.color ?? "blue");
  const [parentId, setParentId] = useState<string | null>(existing?.parentId ?? null);
  const [more, setMore] = useState(start === "more");
  const [mergeInto, setMergeInto] = useState("");
  // Where the bank's words go when you archive it, unless you pick: its parent (Bars → Food & drink), else No category.
  const [bankTo, setBankTo] = useState(() => (existing ? (archiveLandsIn(state, existing) ?? "") : ""));
  const [error, setError] = useState<{ at: Where; words: string } | null>(null);

  const live = activeCategories(state).filter((c) => !c.archived);
  const under = existing ? live.filter((c) => c.parentId === existing.id) : [];
  const parents = live.filter((c) => !c.parentId && c.id !== existing?.id);
  const mergeTargets = live.filter((c) => c.id !== existing?.id && c.parentId !== existing?.id);
  const count = existing ? (counts[existing.id] ?? 0) : 0;
  const target = mergeTargets.find((c) => c.id === mergeInto);
  // Archiving takes the categories under it along, and the bank's categories that land in any of them move.
  const group = new Set([existing?.id, ...under.map((c) => c.id)]);
  const landing = Object.entries(state.bankMap).filter(([, id]) => id !== null && group.has(id)).map(([words]) => bankWords(words));
  const bankTargets = live.filter((c) => !group.has(c.id));

  /** Each change is its own history entry; stop at the first that can't be saved, and say so next to what was pressed. */
  const run = async (at: Where, changes: Change[]) => {
    setSaving(true);
    for (const change of changes) {
      const outcome = await store.change(change);
      if (!outcome.ok) {
        setSaving(false);
        setError({ at, words: outcome.error });
        return;
      }
    }
    setSaving(false);
    onClose();
  };

  const save = () => {
    if (!existing) {
      void run("save", [{ kind: "createCategory", name, parentId, color }]);
      return;
    }
    const changes: Change[] = [];
    if (name.trim() !== existing.name) changes.push({ kind: "renameCategory", id: existing.id, name });
    if (color !== existing.color) changes.push({ kind: "setColor", id: existing.id, color });
    if (parentId !== existing.parentId) changes.push({ kind: "setParent", id: existing.id, parentId });
    void run("save", changes);
  };

  const merge = () => {
    if (!existing) return;
    if (!target) return setError({ at: "merge", words: "Pick a category to merge into" });
    void run("merge", [{ kind: "mergeCategory", from: existing.id, into: target.id }]);
  };

  const errorAt = (at: Where) =>
    error?.at === at && (
      <p role="alert" className="text-caption text-destructive">
        {error.words}
      </p>
    );

  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <Field label="Name">
        <input autoFocus={!existing || start === "name"} value={name} onChange={(e) => setName(e.target.value)} maxLength={40} className={inputClass} />
      </Field>

      <fieldset className="flex flex-col gap-1.5">
        <legend className="mb-1.5 text-caption font-medium text-muted-foreground">Color</legend>
        <div className="flex flex-wrap gap-1">
          {categoryColors.map((c) => (
            <button
              key={c}
              type="button"
              aria-label={c}
              aria-pressed={color === c}
              onClick={() => setColor(c)}
              className="tap flex size-10 items-center justify-center rounded-full outline-none focus-visible:ring-[3px] focus-visible:ring-ring"
            >
              <span className={cn("flex size-7 items-center justify-center rounded-full", categoryColorClass[c], color === c && "ring-2 ring-foreground ring-offset-2 ring-offset-card")}>
                {color === c && <Check className="size-4 text-white" aria-hidden />}
              </span>
            </button>
          ))}
        </div>
      </fieldset>

      <Field label="Sits under" hint={under.length > 0 ? "It has categories under it, so it stays at the top." : undefined}>
        <select
          value={parentId ?? ""}
          disabled={under.length > 0}
          onChange={(e) => setParentId(e.target.value || null)}
          className={inputClass}
        >
          <option value="">Nothing (top level)</option>
          {parents.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </Field>

      {errorAt("save")}

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" disabled={saving}>{existing ? "Save" : "Create"}</Button>
      </div>

      {existing && (
        <div className="flex flex-col gap-4 border-t pt-2">
          <button
            type="button"
            aria-expanded={more}
            aria-controls="category-more"
            onClick={() => setMore((m) => !m)}
            className="tap -mx-2 flex min-h-11 items-center justify-between rounded-lg px-2 text-left font-medium hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring focus-visible:outline-none"
          >
            Merge or archive
            <ChevronDown className={cn("size-4 text-muted-foreground transition-transform duration-200 ease-out", more && "rotate-180")} aria-hidden />
          </button>
          {more && (
            <div id="category-more" className="flex flex-col gap-6">
              <section aria-label="Merge" className="flex flex-col gap-2">
                <Field
                  label="Merge into"
                  hint={mergeHint(existing.name, count, under.length)}
                >
                  <select
                    value={mergeInto}
                    onChange={(e) => {
                      setMergeInto(e.target.value);
                      setError(null);
                    }}
                    className={inputClass}
                  >
                    <option value="">Pick a category</option>
                    {mergeTargets.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </Field>
                {errorAt("merge")}
                <Button type="button" variant="secondary" disabled={saving} onClick={merge}>
                  {target ? (count > 0 ? `Merge ${paymentsWord(count)} into ${target.name}` : `Merge into ${target.name}`) : "Merge"}
                </Button>
              </section>
              <section aria-label="Archive" className="flex flex-col gap-2">
                <p className="text-caption text-muted-foreground">
                  Archive: its payments keep it, but it leaves the picker{under.length > 0 ? `, and so ${under.length === 1 ? "does the category" : "do the categories"} under it` : ""}.
                </p>
                {landing.length > 0 && (
                  <Field
                    label={`${landing.length === 1 ? "1 bank category lands" : `${formatCount(landing.length)} bank categories land`} here. Move ${landing.length === 1 ? "it" : "them"} to`}
                    hint={`The bank's ${landing.join(", ")}: new payments go there. Payments already here keep theirs.`}
                  >
                    <select value={bankTo} onChange={(e) => setBankTo(e.target.value)} className={inputClass}>
                      <option value="">No category</option>
                      {bankTargets.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.parentId ? `  ${c.name}` : c.name}
                        </option>
                      ))}
                    </select>
                  </Field>
                )}
                {errorAt("archive")}
                <Button
                  type="button"
                  variant="outline"
                  disabled={saving}
                  onClick={() => void run("archive", [{ kind: "archiveCategory", id: existing.id, archived: true, bankTo: bankTo || null }])}
                >
                  {under.length > 0 ? `Archive ${existing.name} and the ${formatCount(under.length)} under it` : `Archive ${existing.name}`}
                </Button>
              </section>
            </div>
          )}
        </div>
      )}
    </form>
  );
}
