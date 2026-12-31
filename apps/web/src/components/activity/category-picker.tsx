"use client";

import * as Popover from "@radix-ui/react-popover";
import { Check, ChevronDown, Pencil, Plus } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";

import { CategoryDot } from "@/components/category-dot";
import { inputClass } from "@/components/sheet";
import type { Category } from "@/lib/labels/state";
import { useTabStore, useTabView } from "@/lib/tab/store";
import { activeCategories, categoriesHref, findCategory } from "@/lib/tab/views";
import { cn } from "@/lib/utils";

/**
 * Pick one of your categories, or type a new one and press "+ New".
 * Archived categories stay on old rows but don't show in the list.
 */
export function CategoryPicker({
  value,
  onPick,
  label = "Category",
  row,
}: {
  value: string | null;
  onPick: (categoryId: string | null) => void;
  label?: string;
  /** A full-width row ("Category  ● Restaurants ▾"), with a quiet note beside the name ("bank's guess"). */
  row?: { note?: string | undefined };
}) {
  const { state } = useTabView();
  const store = useTabStore();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [error, setError] = useState("");
  const pathname = usePathname();
  const current = findCategory(state, value);

  const usable = activeCategories(state).filter((c) => !c.archived);
  const needle = q.trim().toLowerCase();
  const matches = (c: Category) => !needle || c.name.toLowerCase().includes(needle);
  const tops = usable.filter((c) => !c.parentId);
  const exact = usable.some((c) => c.name.toLowerCase() === needle);
  // Typing the name of an archived category offers it back rather than a duplicate.
  const archivedMatch = activeCategories(state).find((c) => c.archived && c.name.toLowerCase() === needle);

  const pick = (id: string | null) => {
    onPick(id);
    setOpen(false);
    setQ("");
    setError("");
  };

  const bringBack = async (category: Category) => {
    const outcome = await store.change({ kind: "archiveCategory", id: category.id, archived: false });
    if (!outcome.ok) return setError(outcome.error);
    pick(category.id);
  };

  const create = async () => {
    const outcome = await store.change({ kind: "createCategory", name: q, parentId: null, color: "gray" });
    if (!outcome.ok) return setError(outcome.error);
    // The server makes the new category's id; it's in the change's history entry.
    const slot = outcome.entry?.patches.find((p) => p.slot.k === "category")?.slot;
    if (slot?.k === "category") pick(slot.id);
  };

  const option = (c: Category, nested: boolean) => (
    <button
      key={c.id}
      type="button"
      role="option"
      aria-selected={c.id === value}
      onClick={() => pick(c.id)}
      className={cn(
        "tap flex h-10 w-full items-center gap-2 rounded-md px-2 text-left hover:bg-accent focus-visible:bg-accent focus-visible:outline-none",
        nested && "pl-6",
      )}
    >
      <CategoryDot color={c.color} />
      <span className="flex-1 truncate">{c.name}</span>
      {c.id === value && <Check className="size-4 text-link" aria-hidden />}
    </button>
  );

  return (
    <Popover.Root
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setError("");
      }}
    >
      <Popover.Trigger asChild>
        {row ? (
          <button
            type="button"
            data-testid="card-category"
            aria-label={`${label}: ${current?.name ?? "No category"}${row.note ? `, ${row.note}` : ""}`}
            className="tap flex min-h-11 w-full items-center gap-3 rounded-xl border bg-card px-3 text-left transition-colors hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring focus-visible:outline-none"
          >
            <span className="text-caption text-muted-foreground">{label}</span>
            <span className="ml-auto flex min-w-0 items-center gap-2 font-medium">
              <CategoryDot color={current?.color} />
              <span className="truncate">{current?.name ?? "No category"}</span>
            </span>
            {row.note && <span className="shrink-0 text-caption text-muted-foreground">{row.note}</span>}
            <ChevronDown className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          </button>
        ) : (
        <button
          type="button"
          aria-label={`${label}: ${current?.name ?? "No category"}`}
          className="tap flex h-10 min-w-0 items-center gap-2 rounded-lg border bg-card px-3 font-medium shadow-xs transition-colors hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring focus-visible:outline-none"
        >
          <CategoryDot color={current?.color} />
          <span className="truncate">{current?.name ?? "No category"}</span>
          {current?.archived && <span className="text-caption text-muted-foreground">archived</span>}
          <ChevronDown className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        </button>
        )}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="start"
          sideOffset={6}
          collisionPadding={12}
          className="z-50 flex max-h-[min(26rem,var(--radix-popover-content-available-height))] w-[min(20rem,calc(100vw-24px))] flex-col gap-2 rounded-xl border bg-popover p-2 text-popover-foreground shadow-lg"
        >
          <input
            autoFocus
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setError("");
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && needle && !exact) {
                e.preventDefault();
                if (archivedMatch) bringBack(archivedMatch);
                else create();
              }
            }}
            placeholder="Find or create"
            aria-label="Find or create a category"
            className={inputClass}
          />
          <div role="listbox" aria-label="Categories" className="flex flex-col overflow-y-auto">
            {tops.map((top) => {
              const kids = usable.filter((c) => c.parentId === top.id && matches(c));
              if (!matches(top) && kids.length === 0) return null;
              return (
                <div key={top.id} className="flex flex-col">
                  {option(top, false)}
                  {kids.map((k) => option(k, true))}
                </div>
              );
            })}
            {!needle && (
              <button
                type="button"
                role="option"
                aria-selected={value === null}
                onClick={() => pick(null)}
                className="tap flex h-10 items-center gap-2 rounded-md px-2 text-left text-muted-foreground hover:bg-accent"
              >
                <CategoryDot color={undefined} />
                No category
              </button>
            )}
          </div>
          {archivedMatch && (
            <button
              type="button"
              onClick={() => bringBack(archivedMatch)}
              className="tap flex h-10 items-center gap-2 rounded-md px-2 text-left font-medium text-link hover:bg-accent"
            >
              <CategoryDot color={archivedMatch.color} />
              Bring back “{archivedMatch.name}”
            </button>
          )}
          {needle && !exact && !archivedMatch && (
            <button
              type="button"
              onClick={create}
              className="tap flex h-10 items-center gap-2 rounded-md px-2 text-left font-medium text-link hover:bg-accent"
            >
              <Plus className="size-4" aria-hidden />
              New “{q.trim()}”
            </button>
          )}
          {error && (
            <p role="alert" className="px-2 text-caption text-destructive">
              {error}
            </p>
          )}
          <div role="separator" className="-mx-2 border-t" />
          <Link
            href={categoriesHref(pathname)}
            onClick={() => setOpen(false)}
            className="tap flex h-10 items-center gap-2 rounded-md px-2 text-left text-muted-foreground hover:bg-accent focus-visible:bg-accent focus-visible:outline-none"
          >
            <Pencil className="size-4" aria-hidden />
            Edit categories…
          </Link>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
