"use client";

import { useCallback, useEffect, useState } from "react";
import { usePlaidLink } from "react-plaid-link";

import type { AccountView } from "@/components/accounts/account";
import { oauthResume, SAVED_KEY, type SavedWindow } from "@/components/accounts/plaid-resume";

const TRY_AGAIN = "Couldn't reach Plaid. Nothing changed; try again.";
const LOST = "Your bank sent you back, but Plaid's window had closed. Nothing changed; connect again.";

/** The browser's storage, or null where it's off (private mode can refuse it). */
function storage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/**
 * Plaid's sign-in window (Plaid Link). Tab's server makes a one-time link
 * token; the window hands back a one-time public token, which goes straight to
 * the server to be swapped. The access token never comes near the browser (F2).
 * With an account, it reopens that bank's login to sign in again (E9).
 * An OAuth bank sends you back to Accounts mid-way; the window picks up where
 * it left off (plaid-resume.ts).
 * Render `window` somewhere: it loads Plaid's script only once you ask to connect.
 */
export function usePlaidWindow({
  accounts,
  onConnected,
  onReconnected,
  onError,
}: {
  accounts: AccountView[];
  onConnected: () => void;
  onReconnected: (account: AccountView) => void;
  /** `changed`: the server learned something about the login (Plaid can't reopen it), so the screen should read it again. */
  onError: (message: string, changed?: boolean) => void;
}) {
  const [session, setSession] = useState<{ token: string; account: AccountView | undefined; receivedRedirectUri?: string } | null>(null);
  const [busy, setBusy] = useState(false);

  // Back from an OAuth bank: reopen the same window, then tidy the address.
  useEffect(() => {
    const resume = oauthResume(
      window.location.href,
      storage()?.getItem(SAVED_KEY) ?? null,
      accounts.map((a) => a.id),
    );
    if (resume.kind === "none") return;
    window.history.replaceState(null, "", window.location.pathname);
    if (resume.kind === "lost") {
      storage()?.removeItem(SAVED_KEY);
      return onError(LOST);
    }
    const account = accounts.find((a) => a.id === resume.accountId);
    // The saved token is in this browser only, so it can't be initial state (the server renders first).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSession({ token: resume.token, account, receivedRedirectUri: resume.receivedRedirectUri });
    // Once, on arrival: later changes to the list mustn't reopen the window.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const close = () => {
    storage()?.removeItem(SAVED_KEY);
    setSession(null);
  };

  const start = useCallback(
    async (account?: AccountView) => {
      setBusy(true);
      const res = await fetch("/api/plaid/link-token", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(account ? { itemId: account.itemId } : {}),
      }).catch(() => null);
      // 409: Plaid can't reopen this login (Tab can't read its saved access); the server says why, in words.
      const body = res?.ok || res?.status === 409 ? ((await res.json().catch(() => null)) as { linkToken?: string; error?: string } | null) : null;
      setBusy(false);
      if (!body?.linkToken) return onError(body?.error ?? TRY_AGAIN, res?.status === 409);
      const saved: SavedWindow = account ? { token: body.linkToken, accountId: account.id } : { token: body.linkToken };
      storage()?.setItem(SAVED_KEY, JSON.stringify(saved));
      setSession({ token: body.linkToken, account });
    },
    [onError],
  );

  const finish = async (publicToken: string) => {
    const account = session?.account;
    close();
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
    // start and finish answer every failure in words (onError), never by rejecting: nothing waits on them.
    connect: () => void start(),
    reconnect: (account: AccountView) => void start(account),
    window: session ? (
      <PlaidWindow key={session.token} token={session.token} receivedRedirectUri={session.receivedRedirectUri} onSuccess={(publicToken) => void finish(publicToken)} onExit={close} />
    ) : null,
  };
}

/** Opens Plaid's window as soon as its script has the token. */
function PlaidWindow({
  token,
  receivedRedirectUri,
  onSuccess,
  onExit,
}: {
  token: string;
  receivedRedirectUri: string | undefined;
  onSuccess: (publicToken: string) => void;
  onExit: () => void;
}) {
  const { open, ready } = usePlaidLink({ token, ...(receivedRedirectUri ? { receivedRedirectUri } : {}), onSuccess, onExit });
  useEffect(() => {
    if (ready) open();
  }, [ready, open]);
  return null;
}
