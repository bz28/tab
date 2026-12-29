"use client";

import { useCallback, useEffect, useState } from "react";
import { usePlaidLink } from "react-plaid-link";

import type { AccountView } from "@/components/accounts/account";

const TRY_AGAIN = "Couldn't reach Plaid. Nothing changed; try again.";

/**
 * Plaid's sign-in window (Plaid Link). Tab's server makes a one-time link
 * token; the window hands back a one-time public token, which goes straight to
 * the server to be swapped. The access token never comes near the browser (F2).
 * With an account, it reopens that bank's login to sign in again (E9).
 * Render `window` somewhere: it loads Plaid's script only once you ask to connect.
 */
export function usePlaidWindow({
  onConnected,
  onReconnected,
  onError,
}: {
  onConnected: () => void;
  onReconnected: (account: AccountView) => void;
  onError: (message: string) => void;
}) {
  const [session, setSession] = useState<{ token: string; account: AccountView | undefined } | null>(null);
  const [busy, setBusy] = useState(false);

  const start = useCallback(
    async (account?: AccountView) => {
      setBusy(true);
      const res = await fetch("/api/plaid/link-token", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(account ? { itemId: account.itemId } : {}),
      }).catch(() => null);
      const body = res?.ok ? ((await res.json()) as { linkToken?: string }) : null;
      setBusy(false);
      if (!body?.linkToken) return onError(TRY_AGAIN);
      setSession({ token: body.linkToken, account });
    },
    [onError],
  );

  const finish = async (publicToken: string) => {
    const account = session?.account;
    setSession(null);
    setBusy(true);
    const res = await fetch(account ? "/api/plaid/reconnected" : "/api/plaid/exchange", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(account ? { itemId: account.itemId } : { publicToken }),
    }).catch(() => null);
    setBusy(false);
    if (!res?.ok) {
      // 409: that bank login is in Tab already; the server says why, in words.
      const body = res?.status === 409 ? ((await res.json().catch(() => null)) as { error?: string } | null) : null;
      return onError(body?.error ?? TRY_AGAIN);
    }
    if (account) onReconnected(account);
    else onConnected();
  };

  return {
    busy,
    connect: () => start(),
    reconnect: (account: AccountView) => start(account),
    window: session ? <PlaidWindow key={session.token} token={session.token} onSuccess={finish} onExit={() => setSession(null)} /> : null,
  };
}

/** Opens Plaid's window as soon as its script has the token. */
function PlaidWindow({ token, onSuccess, onExit }: { token: string; onSuccess: (publicToken: string) => void; onExit: () => void }) {
  const { open, ready } = usePlaidLink({ token, onSuccess, onExit });
  useEffect(() => {
    if (ready) open();
  }, [ready, open]);
  return null;
}
