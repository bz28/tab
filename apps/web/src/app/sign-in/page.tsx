import { redirect } from "next/navigation";
import { currentUser } from "@/lib/server/session";
import { SignInForm } from "./sign-in-form";

export const metadata = { title: "Sign in · Tab" };

export default async function SignInPage() {
  if (await currentUser()) redirect("/");
  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center gap-8 px-6">
      <div className="space-y-2 text-center">
        <h1 className="text-4xl font-semibold tracking-tight">Tab</h1>
        <p className="text-muted-foreground text-sm">Sign in with Face ID or Touch ID. No password.</p>
      </div>
      <SignInForm />
    </main>
  );
}
