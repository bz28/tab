"use client";

import { Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { usePlaidWindow } from "@/components/accounts/use-plaid-window";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * The first screen before any account is connected: what will show up here,
 * and Connect a bank right there (Plaid's window, as on Accounts), not a trip
 * to another tab.
 */
export function ConnectFirst({ title, children }: { title: string; children: React.ReactNode }) {
  const router = useRouter();
  const [notice, setNotice] = useState("");
  const plaid = usePlaidWindow({
    // Nothing is connected yet. An OAuth bank comes back to Accounts, which picks the window up there.
    accounts: [],
    onConnected: () => {
      setNotice("Connected. Your payments are on their way.");
      router.refresh();
    },
    onReconnected: () => router.refresh(),
    onError: setNotice,
  });
  return (
    <section data-slot="connect-first" className="flex max-w-md flex-col items-start gap-3.5 px-2 pt-10">
      <h2 className="hero text-[2rem] leading-[1.05] text-balance">{title}</h2>
      <div className="text-muted-foreground text-pretty">{children}</div>
      <Button size="lg" onClick={() => plaid.connect()} disabled={plaid.busy}>
        <Plus aria-hidden />
        Connect a bank
      </Button>
      <p className="text-caption text-muted-foreground">Read-only through Plaid. Tab can&apos;t move money.</p>
      <p role="status" className={cn("text-caption text-muted-foreground", !notice && "sr-only")}>
        {notice}
      </p>
      {plaid.window}
    </section>
  );
}
