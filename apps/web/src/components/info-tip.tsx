"use client";

import * as Popover from "@radix-ui/react-popover";
import { Info } from "lucide-react";
import { useRef, useState } from "react";

import { glossary, type GlossaryTerm } from "@/lib/glossary";
import { cn } from "@/lib/utils";

/**
 * A term's one-line meaning. With `children`, the words themselves are what
 * you tap (a dotted underline, no icon in the middle of a sentence); without,
 * a small ⓘ. On a laptop it opens on hover; on a phone, on tap. The words come
 * from the glossary, so each term means one thing everywhere.
 */
export function InfoTip({ name, className, children }: { name: GlossaryTerm; className?: string; children?: React.ReactNode }) {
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
          // The visible words lead the name, so voice control finds it by what it says.
          aria-label={children ? `${typeof children === "string" ? children : term}, what "${term}" means` : `What "${term}" means`}
          data-slot="info-tip"
          onPointerDown={(event) => {
            pointer.current = event.pointerType;
          }}
          onPointerEnter={hoverOpen}
          onPointerLeave={hoverClose}
          onClick={(event) => {
            // Toggled here, not by Radix, so a term inside a link opens its meaning instead of following the link.
            // Hover already opened it: a click keeps it open rather than closing it.
            event.preventDefault();
            event.stopPropagation();
            setOpen(pointer.current === "mouse" ? true : !open);
            pointer.current = "";
          }}
          className={cn(
            children
              ? // The term itself, dotted: 44px to tap, the invisible area around it part of the button.
                "relative inline cursor-help rounded-sm text-inherit underline decoration-current/45 decoration-dotted decoration-1 underline-offset-4 transition-colors before:absolute before:-inset-x-1 before:-inset-y-3.5 before:min-w-11 before:content-[''] hover:decoration-current focus-visible:ring-2 focus-visible:ring-ring"
              : // 16px to see, 44px to tap: the invisible area around it is part of the button.
                "relative inline-flex size-4 shrink-0 items-center justify-center rounded-full align-[-0.15em] text-muted-foreground transition-colors before:absolute before:-inset-3.5 before:content-[''] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
            open && (children ? "decoration-current" : "text-foreground"),
            className,
          )}
        >
          {children ?? <Info className="size-3.5" aria-hidden />}
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          // Below the term, so the line it sits in (and the one above) stays readable.
          side="bottom"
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

/** A term you tap for its meaning: the words, dotted, kept on one line. */
export function Term({ name, label, className }: { name: GlossaryTerm; label?: string; className?: string }) {
  return (
    <InfoTip name={name} className={cn("whitespace-nowrap", className)}>
      {label ?? glossary[name].term}
    </InfoTip>
  );
}
