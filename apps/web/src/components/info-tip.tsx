"use client";

import * as Popover from "@radix-ui/react-popover";
import { Info } from "lucide-react";
import { useRef, useState } from "react";

import { glossary, type GlossaryTerm } from "@/lib/glossary";
import { cn } from "@/lib/utils";

/**
 * The ⓘ beside a term. On a laptop it opens on hover; on a phone, on tap.
 * The words come from the glossary, so each term means one thing everywhere.
 */
export function InfoTip({ name, className }: { name: GlossaryTerm; className?: string }) {
  const { term, meaning } = glossary[name];
  const [open, setOpen] = useState(false);
  const pointer = useRef<string>("");
  const closeTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  // A mouse opens it by hovering, and moving onto the text keeps it open.
  const hoverOpen = (event: React.PointerEvent) => {
    if (event.pointerType !== "mouse") return;
    clearTimeout(closeTimer.current);
    setOpen(true);
  };
  const hoverClose = (event: React.PointerEvent) => {
    if (event.pointerType !== "mouse") return;
    closeTimer.current = setTimeout(() => setOpen(false), 120);
  };

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <button
          type="button"
          aria-label={`What "${term}" means`}
          data-slot="info-tip"
          onPointerDown={(event) => {
            pointer.current = event.pointerType;
          }}
          onPointerEnter={hoverOpen}
          onPointerLeave={hoverClose}
          onClick={(event) => {
            // Hover already opened it: a click keeps it open rather than closing it.
            if (pointer.current === "mouse") {
              event.preventDefault();
              setOpen(true);
            }
            pointer.current = "";
          }}
          className={cn(
            // 16px to see, 44px to tap: the invisible area around it is part of the button.
            "relative inline-flex size-4 shrink-0 items-center justify-center rounded-full align-[-0.15em] text-muted-foreground transition-colors",
            "before:absolute before:-inset-3.5 before:content-[''] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
            open && "text-foreground",
            className,
          )}
        >
          <Info className="size-3.5" aria-hidden />
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          side="top"
          sideOffset={8}
          collisionPadding={12}
          onPointerEnter={hoverOpen}
          onPointerLeave={hoverClose}
          onOpenAutoFocus={(event) => event.preventDefault()}
          className="z-50 max-w-[min(18rem,calc(100vw-24px))] rounded-lg border bg-popover px-3 py-2 text-caption text-popover-foreground shadow-lg data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=closed]:animate-out data-[state=closed]:fade-out-0"
        >
          <span className="font-semibold">{term}</span>
          <span className="text-muted-foreground"> · {meaning}</span>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** A term followed by its ⓘ, kept on one line. */
export function Term({ name, label, className }: { name: GlossaryTerm; label?: string; className?: string }) {
  return (
    <span className={cn("inline-flex items-baseline gap-1 whitespace-nowrap", className)}>
      {label ?? glossary[name].term}
      <InfoTip name={name} />
    </span>
  );
}
