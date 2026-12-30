import { localDate, NEW_YORK } from "@tab/ledger";
import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { SignInForm } from "@/app/sign-in/sign-in-form";
import { currentUser } from "@/lib/server/session";

export const metadata: Metadata = { title: "Sign in · Tab" };

export default async function SignInPage() {
  // Already signed in: straight to Home.
  if (await currentUser()) redirect("/");
  // This month's name in New York, for the one line that says what Tab is for.
  const month = new Date(`${localDate(new Date().toISOString(), NEW_YORK)}T12:00:00Z`).toLocaleString("en-US", { month: "long", timeZone: "UTC" });
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-sm flex-col justify-center gap-8 px-6 py-10 pb-[max(2.5rem,env(safe-area-inset-bottom))]">
      <div className="flex flex-col gap-3">
        <span
          aria-hidden
          className="flex size-11 items-center justify-center rounded-xl bg-primary text-title font-semibold text-primary-foreground"
        >
          T
        </span>
        <h1 className="hero text-[2.375rem] leading-[1.05] text-balance">Know what {month} really cost you.</h1>
        <p className="text-muted-foreground text-pretty">
          Tab splits shared bills out of your spending, so a $200.00 Ticketmaster order for three counts as $66.67, and
          tracks who still owes you.
        </p>
      </div>
      <SignInForm />
    </main>
  );
}
