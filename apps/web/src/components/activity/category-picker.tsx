"use client";

import * as Popover from "@radix-ui/react-popover";
import { Check, ChevronDown, Pencil, Plus } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Fragment, useEffect, useId, useState } from "react";

import { CategoryDot } from "@/components/category-dot";
import { inputClass } from "@/components/sheet";
import type { Category } from "@/lib/labels/state";
import { useTabStore, useTabView } from "@/lib/tab/store";
import { activeCategories, categoriesHref, findCategory } from "@/lib/tab/views";
import { cn } from "@/lib/utils";

/**
 * Pick one of your categories, or type a new one and create it. The likely ones
 * (`suggested`: the bank's guess, this merchant's last two) come first, then
 * every category A–Z. Typing filters; ↑ ↓ move the highlight and Enter picks
 * the highlighted one, the first match to start. "Create “x”" is a line of
 * its own, after the matches: Enter picks it only when nothing matches, so a
 * typo never makes a category ("gift" with Gifts listed picks Gifts).
 * Archived categories stay on old rows but don't show in the list.
 */
export function CategoryPicker({
  value,
  onPick,
  label = "Category",
  row,
  suggested = [],
}: {
  value: string | null;
  onPick: (categoryId: string | null) => void;
  label?: string;
  /** A full-width row ("Category  ● Restaurants ▾"), with a quiet note beside the name ("bank's guess"). */
  row?: { note?: string | undefined; attention?: boolean };
  /** The likely ones, first in the list under "Suggested" (`likelyCategories`). */
  suggested?: readonly string[];
}) {
  const { state } = useTabView();
  const store = useTabStore();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [error, setError] = useState("");
  // Which line Enter picks: an index into `lines`, reset to the first whenever what's typed changes.
  const [active, setActive] = useState(0);
  const pathname = usePathname();
  const listId = useId();
  const current = findCategory(state, value);

  const usable = activeCategories(state).filter((c) => !c.archived);
  const needle = q.trim().toLowerCase();
  const matches = (c: Category) => !needle || c.name.toLowerCase().includes(needle);
  const tops = usable.filter((c) => !c.parentId);
  const exact = usable.some((c) => c.name.toLowerCase() === needle);
  // Typing the name of an archived category offers it back rather than a duplicate.
  const archivedMatch = activeCategories(state).find((c) => c.archived && c.name.toLowerCase() === needle);
  const likely = needle ? [] : suggested.flatMap((id) => usable.filter((c) => c.id === id));

  // Every line in the order shown, one list for the screen and the keys alike.
  type Line = { key: string; kind: "category"; category: Category; nested: boolean } | { key: string; kind: "none" | "bringBack" | "create" };
  const lines: Line[] = [
    ...likely.map((c): Line => ({ key: `likely:${c.id}`, kind: "category", category: c, nested: false })),
    ...tops.flatMap((top): Line[] => {
      const kids = usable.filter((c) => c.parentId === top.id && matches(c));
      if (!matches(top) && kids.length === 0) return [];
      return [{ key: top.id, kind: "category", category: top, nested: false }, ...kids.map((k): Line => ({ key: k.id, kind: "category", category: k, nested: true }))];
    }),
    ...(!needle ? [{ key: "none", kind: "none" } as const] : []),
    ...(archivedMatch ? [{ key: "bringBack", kind: "bringBack" } as const] : []),
    ...(needle && !exact && !archivedMatch ? [{ key: "create", kind: "create" } as const] : []),
  ];
  const at = Math.min(active, Math.max(0, lines.length - 1));
  // The highlighted line stays in view as ↑ ↓ move it.
  useEffect(() => {
    if (open) document.getElementById(`${listId}-${at}`)?.scrollIntoView({ block: "nearest" });
  }, [open, at, listId]);

  const pick = (id: string | null) => {
    onPick(id);
    setOpen(false);
    setQ("");
    setActive(0);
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

  const choose = (line: Line | undefined) => {
    if (!line) return;
    if (line.kind === "category") pick(line.category.id);
    else if (line.kind === "none") pick(null);
    else if (line.kind === "bringBack" && archivedMatch) void bringBack(archivedMatch);
    else if (line.kind === "create") void create();
  };

  const option = (line: Line, i: number) => {
    const on = i === at;
    const common = {
      id: `${listId}-${i}`,
      type: "button" as const,
      role: "option",
      tabIndex: -1,
      onClick: () => choose(line),
      onMouseMove: () => setActive(i),
      "data-active": on || undefined,
    };
    if (line.kind === "category") {
      const c = line.category;
      return (
        <button
          key={line.key}
          {...common}
          aria-selected={c.id === value}
          className={cn("tap flex h-10 w-full shrink-0 items-center gap-2 rounded-md px-2 text-left", on && "bg-accent", line.nested && "pl-6")}
        >
          <CategoryDot color={c.color} />
          <span className="flex-1 truncate">{c.name}</span>
          {c.id === value && <Check className="size-4 text-link" aria-hidden />}
        </button>
      );
    }
    if (line.kind === "none")
      return (
        <button key={line.key} {...common} aria-selected={value === null} className={cn("tap flex h-10 shrink-0 items-center gap-2 rounded-md px-2 text-left text-muted-foreground", on && "bg-accent")}>
          <CategoryDot color={undefined} />
          No category
        </button>
      );
    if (line.kind === "bringBack")
      return (
        <button key={line.key} {...common} aria-selected={false} className={cn("tap flex h-10 shrink-0 items-center gap-2 rounded-md px-2 text-left font-medium text-link", on && "bg-accent")}>
          <CategoryDot color={archivedMatch?.color} />
          Bring back “{archivedMatch?.name}”
        </button>
      );
    return (
      <button key={line.key} {...common} aria-selected={false} className={cn("tap flex h-10 shrink-0 items-center gap-2 rounded-md px-2 text-left font-medium text-link", on && "bg-accent")}>
        <Plus className="size-4" aria-hidden />
        Create “{q.trim()}”
      </button>
    );
  };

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
            {row.note && <span className={cn("shrink-0 text-caption", row.attention ? "font-semibold text-attention" : "text-muted-foreground")}>{row.note}</span>}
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
            role="combobox"
            aria-expanded
            aria-controls={listId}
            aria-activedescendant={lines.length ? `${listId}-${at}` : undefined}
            aria-autocomplete="list"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setActive(0);
              setError("");
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                const step = e.key === "ArrowDown" ? 1 : -1;
                setActive((lines.length + at + step) % Math.max(1, lines.length));
              } else if (e.key === "Enter") {
                e.preventDefault();
                choose(lines[at]);
              }
            }}
            placeholder="Find or create"
            aria-label="Find or create a category"
            className={inputClass}
          />
          <div id={listId} role="listbox" aria-label="Categories" className="flex flex-col overflow-y-auto">
            {likely.length > 0 && (
              <p className="px-2 pt-1 pb-0.5 text-caption font-semibold text-muted-foreground" aria-hidden>
                Suggested
              </p>
            )}
            {lines.map((line, i) => (
              <Fragment key={line.key}>
                {likely.length > 0 && i === likely.length && (
                  <p className="px-2 pt-2 pb-0.5 text-caption font-semibold text-muted-foreground" aria-hidden>
                    All categories
                  </p>
                )}
                {option(line, i)}
              </Fragment>
            ))}
          </div>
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
