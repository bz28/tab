"use client";

import { ScanFace } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";

const inputClass =
  "h-11 w-full rounded-lg border border-input bg-background px-3 text-body outline-none focus-visible:ring-[3px] focus-visible:ring-ring";

type Result = { error: { message?: string | undefined } | null } | undefined;

/** Sign in with a passkey, or create an account (invite code, then a passkey). */
export function SignInForm() {
  const router = useRouter();
  const [mode, setMode] = useState<"sign-in" | "sign-up">("sign-in");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  /** Never rejects: a failed attempt (thrown or answered) is said in words, so the buttons don't wait on it. */
  async function run(attempt: () => Promise<Result>) {
    setBusy(true);
    setNotice("");
    const result = await attempt().catch(() => ({ error: { message: undefined } }));
    setBusy(false);
    if (result?.error) {
      setNotice(result.error.message || "That didn't work. Try again.");
      return;
    }
    router.replace("/");
    router.refresh();
  }

  function switchTo(next: "sign-in" | "sign-up") {
    setNotice("");
    setMode(next);
  }

  const status = (
    <p role="status" className={notice ? "text-center text-caption text-attention" : "sr-only"}>
      {notice}
    </p>
  );

  const passkeyNote = (
    <p className="text-center text-caption text-balance text-muted-foreground">Your phone&apos;s Face ID or Touch ID signs you in. No password.</p>
  );

  if (mode === "sign-in") {
    return (
      <div className="flex w-full flex-col items-center gap-3">
        <Button size="lg" className="w-full" disabled={busy} onClick={() => void run(() => authClient.signIn.passkey())}>
          <ScanFace className="size-5" aria-hidden />
          Sign in with Face ID / Touch ID
        </Button>
        {passkeyNote}
        {status}
        <Button variant="link" onClick={() => switchTo("sign-up")}>
          New here? Create an account
        </Button>
      </div>
    );
  }

  return (
    <form
      className="flex w-full flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        const body = { name: form.get("name"), email: form.get("email"), code: form.get("code") };
        void run(async () => {
          // Step 1 checks the invite code in a POST body (never a URL); step 2 makes the passkey.
          const started = await authClient.$fetch("/sign-up/start", { method: "POST", body });
          if (started.error) return started;
          return authClient.passkey.addPasskey({ createSession: true });
        });
      }}
    >
      <label className="flex flex-col gap-1 font-medium">
        Name
        <input name="name" required autoComplete="name" className={inputClass} />
      </label>
      <label className="flex flex-col gap-1 font-medium">
        Email
        <input name="email" type="email" required autoComplete="email" className={inputClass} />
      </label>
      <label className="flex flex-col gap-1 font-medium">
        Invite code
        <input name="code" required autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} className={inputClass} />
      </label>
      <Button type="submit" size="lg" className="w-full" disabled={busy}>
        <ScanFace className="size-5" aria-hidden />
        Continue with passkey
      </Button>
      {passkeyNote}
      {status}
      <Button type="button" variant="link" onClick={() => switchTo("sign-in")}>
        I already have an account
      </Button>
    </form>
  );
}
