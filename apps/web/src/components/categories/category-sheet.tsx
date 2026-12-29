"use client";

import { Check } from "lucide-react";
import { useState } from "react";

import { categoryColorClass } from "@/components/category-dot";
import { Field, inputClass, Sheet } from "@/components/sheet";
import { Button } from "@/components/ui/button";
import type { Change } from "@/lib/labels/changes";
import { categoryColors, type Category, type CategoryColor } from "@/lib/labels/state";
import { useTabStore, useTabView } from "@/lib/tab/store";
import { activeCategories } from "@/lib/tab/views";
import { cn } from "@/lib/utils";

/** Create a category, or change one: name, color, where it sits, merge, archive. */
export function CategorySheet({
  editing,
  counts,
  onClose,
}: {
  editing: Category | "new" | null;
  counts: Record<string, number>;
  onClose: () => void;
}) {
  const title = editing === "new" ? "New category" : editing ? editing.name : "";
  return (
    <Sheet open={editing !== null} onOpenChange={(open) => !open && onClose()} title={title}>
      {editing && (
        <CategoryForm key={editing === "new" ? "new" : editing.id} editing={editing} counts={counts} onClose={onClose} />
      )}
    </Sheet>
  );
}

function CategoryForm({ editing, counts, onClose }: { editing: Category | "new"; counts: Record<string, number>; onClose: () => void }) {
  const { state } = useTabView();
  const [saving, setSaving] = useState(false);
  const store = useTabStore();
  const existing = editing === "new" ? null : editing;
  const [name, setName] = useState(existing?.name ?? "");
  const [color, setColor] = useState<CategoryColor>(existing?.color ?? "blue");
  const [parentId, setParentId] = useState<string | null>(existing?.parentId ?? null);
  const [mergeInto, setMergeInto] = useState("");
  const [error, setError] = useState("");

  const live = activeCategories(state).filter((c) => !c.archived);
  const hasChildren = existing ? live.some((c) => c.parentId === existing.id) : false;
  const parents = live.filter((c) => !c.parentId && c.id !== existing?.id);
  const mergeTargets = live.filter((c) => c.id !== existing?.id && c.parentId !== existing?.id);
  const count = existing ? (counts[existing.id] ?? 0) : 0;
  const target = mergeTargets.find((c) => c.id === mergeInto);

  /** Each change is its own history entry; stop at the first that can't be saved. */
  const run = async (changes: Change[]) => {
    setSaving(true);
    for (const change of changes) {
      const outcome = await store.change(change);
      if (!outcome.ok) {
        setSaving(false);
        setError(outcome.error);
        return;
      }
    }
    setSaving(false);
    onClose();
  };

  const save = () => {
    if (!existing) {
      return run([{ kind: "createCategory", name, parentId, color }]);
    }
    const changes: Change[] = [];
    if (name.trim() !== existing.name) changes.push({ kind: "renameCategory", id: existing.id, name });
    if (color !== existing.color) changes.push({ kind: "setColor", id: existing.id, color });
    if (parentId !== existing.parentId) changes.push({ kind: "setParent", id: existing.id, parentId });
    return run(changes);
  };

  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <Field label="Name">
        <input autoFocus={!existing} value={name} onChange={(e) => setName(e.target.value)} maxLength={40} className={inputClass} />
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

      <Field label="Sits under" hint={hasChildren ? "It has categories under it, so it stays at the top." : undefined}>
        <select
          value={parentId ?? ""}
          disabled={hasChildren}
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

      {error && (
        <p role="alert" className="text-caption text-destructive">
          {error}
        </p>
      )}

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" disabled={saving}>{existing ? "Save" : "Create"}</Button>
      </div>

      {existing && (
        <div className="flex flex-col gap-4 border-t pt-5">
          <div className="flex flex-col gap-2">
            <Field
              label="Merge into"
              hint={
                target
                  ? `Its ${count === 1 ? "1 row moves" : `${count} rows move`} to ${target.name}, and ${existing.name} goes away. Each row's history notes it; you can undo it.`
                  : "Its rows move to the category you pick."
              }
            >
              <select value={mergeInto} onChange={(e) => setMergeInto(e.target.value)} className={inputClass}>
                <option value="">Pick a category</option>
                {mergeTargets.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </Field>
            <Button
              type="button"
              variant="secondary"
              disabled={!target || saving}
              onClick={() => run([{ kind: "mergeCategory", from: existing.id, into: mergeInto }])}
            >
              {target ? `Merge into ${target.name}` : "Merge"}
            </Button>
          </div>
          <div className="flex items-center justify-between gap-3">
            <p className="text-caption text-muted-foreground">Archive: it stays on old rows but leaves the picker.</p>
            <Button type="button" variant="outline" disabled={saving} onClick={() => run([{ kind: "archiveCategory", id: existing.id, archived: true }])}>
              Archive
            </Button>
          </div>
        </div>
      )}
    </form>
  );
}
