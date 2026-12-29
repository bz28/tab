import { requireUser } from "@/lib/server/session";
import { SignOutButton } from "./sign-out-button";

export default async function Home() {
  const user = await requireUser();
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-4 px-6 text-center">
      <h1 className="text-4xl font-semibold tracking-tight">Tab</h1>
      <p className="text-muted-foreground text-sm">Your spend, what you paid for others, and who owes you.</p>
      <p className="text-sm">Signed in as {user.name}</p>
      <SignOutButton />
    </main>
  );
}
