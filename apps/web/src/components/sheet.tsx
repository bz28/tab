"use client";

import * as Dialog from "@radix-ui/react-dialog";

import { cn } from "@/lib/utils";

/**
 * A focused task: a sheet from the bottom on a phone, a centered window on a
 * laptop. The same look as the Accounts disconnect sheet.
 */
export function Sheet({
  open,
  onOpenChange,
  title,
  description,
  children,
  onCloseAutoFocus,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: React.ReactNode;
  children: React.ReactNode;
  /** Where focus goes once it closes (call `preventDefault` to put it somewhere else than what opened it). */
  onCloseAutoFocus?: (event: Event) => void;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/40 data-[state=open]:animate-in data-[state=open]:fade-in-0" />
        <Dialog.Content
          {...(description ? {} : { "aria-describedby": undefined })}
          {...(onCloseAutoFocus ? { onCloseAutoFocus } : {})}
          className={cn(
            "fixed z-50 flex max-h-[90dvh] flex-col gap-5 overflow-y-auto bg-card p-6 shadow-xl outline-none",
            "inset-x-0 bottom-0 rounded-t-2xl pb-[calc(1.5rem+env(safe-area-inset-bottom))] data-[state=open]:animate-in data-[state=open]:slide-in-from-bottom",
            "sm:inset-x-auto sm:bottom-auto sm:top-1/2 sm:left-1/2 sm:w-full sm:max-w-md sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl sm:pb-6 sm:data-[state=open]:slide-in-from-bottom-0 sm:data-[state=open]:zoom-in-95",
          )}
        >
          <div className="flex flex-col gap-1.5">
            <Dialog.Title className="text-title font-semibold">{title}</Dialog.Title>
            {description && <Dialog.Description className="text-muted-foreground">{description}</Dialog.Description>}
          </div>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** A labeled native select, sized for thumbs. */
export function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-caption font-medium text-muted-foreground">{label}</span>
      {children}
      {hint && <span className="text-caption text-muted-foreground">{hint}</span>}
    </label>
  );
}

export const inputClass =
  "tap h-10 w-full rounded-lg border border-input bg-card px-3 text-base outline-none md:text-body transition-colors placeholder:text-muted-foreground focus-visible:border-primary focus-visible:ring-[3px] focus-visible:ring-ring";
