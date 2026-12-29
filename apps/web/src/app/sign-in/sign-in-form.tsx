"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";

const inputClass =
  "border-input bg-background h-11 w-full rounded-md border px-3 text-base outline-none focus-visible:ring-ring/50 focus-visible:ring-[3px]";

export function SignInForm() {
  const router = useRouter();
  const [mode, setMode] = useState<"sign-in" | "sign-up">("sign-in");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function switchTo(next: "sign-in" | "sign-up") {
    setError(null);
    setMode(next);
  }

  async function run(attempt: () => Promise<{ error: { message?: string | undefined } | null } | undefined>) {
    setBusy(true);
    setError(null);
    const result = await attempt();
    setBusy(false);
    if (result?.error) {
      setError(result.error.message || "That didn't work. Try again.");
      return;
    }
    router.replace("/");
    router.refresh();
  }

  if (mode === "sign-in") {
    return (
      <div className="flex flex-col gap-3">
        <Button size="lg" className="h-11" disabled={busy} onClick={() => run(() => authClient.signIn.passkey())}>
          Sign in with a passkey
        </Button>
        {error && <p role="alert" className="text-destructive text-center text-sm">{error}</p>}
        <Button variant="link" onClick={() => switchTo("sign-up")}>
          New here? Create an account
        </Button>
      </div>
    );
  }

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        const body = { name: form.get("name"), email: form.get("email"), code: form.get("code") };
        run(async () => {
          // Step 1 checks the invite code in a POST body (never a URL); step 2 makes the passkey.
          const started = await authClient.$fetch("/sign-up/start", { method: "POST", body });
          if (started.error) return started;
          return authClient.passkey.addPasskey({ createSession: true });
        });
      }}
    >
      <label className="flex flex-col gap-1 text-sm font-medium">
        Name
        <input name="name" required autoComplete="name" className={inputClass} />
      </label>
      <label className="flex flex-col gap-1 text-sm font-medium">
        Email
        <input name="email" type="email" required autoComplete="email webauthn" className={inputClass} />
      </label>
      <label className="flex flex-col gap-1 text-sm font-medium">
        Invite code
        <input name="code" required autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} className={inputClass} />
      </label>
      <Button type="submit" size="lg" className="h-11" disabled={busy}>
        Create account with a passkey
      </Button>
      {error && <p role="alert" className="text-destructive text-center text-sm">{error}</p>}
      <Button type="button" variant="link" onClick={() => switchTo("sign-in")}>
        I have an account
      </Button>
    </form>
  );
}
