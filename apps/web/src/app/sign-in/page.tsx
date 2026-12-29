import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { SignInForm } from "@/app/sign-in/sign-in-form";
import { Term } from "@/components/info-tip";
import { currentUser } from "@/lib/server/session";

export const metadata: Metadata = { title: "Sign in · Tab" };

export default async function SignInPage() {
  // Already signed in: straight to Home.
  if (await currentUser()) redirect("/");
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-sm flex-col justify-center gap-10 px-6 pb-[env(safe-area-inset-bottom)]">
      <div className="flex flex-col items-center gap-3 text-center">
        <span
          aria-hidden
          className="flex size-14 items-center justify-center rounded-2xl bg-primary text-heading font-semibold text-primary-foreground"
        >
          T
        </span>
        <h1 className="text-heading font-semibold tracking-tight">Tab</h1>
        <p className="text-muted-foreground">What things really cost you, and who owes you.</p>
      </div>
      <div className="flex flex-col items-center gap-3">
        <SignInForm />
        <p className="text-caption text-muted-foreground">
          Uses a <Term name="passkey" label="passkey" />, so there&apos;s no password to remember.
        </p>
      </div>
    </main>
  );
}
