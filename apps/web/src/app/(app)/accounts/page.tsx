import { Screen } from "@/components/app-shell/screen";
import { ChevronRight, Tags } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { AccountList } from "@/components/accounts/account-list";
import { SignOutButton } from "@/components/auth/sign-out-button";
import { Term } from "@/components/info-tip";
import { ownerDb } from "@/lib/server/db";
import { accountsFor } from "@/lib/server/plaid/accounts";
import { requireUser } from "@/lib/server/session";

export const metadata: Metadata = { title: "Accounts · Tab" };

export default async function AccountsPage() {
  const user = await requireUser();
  const accounts = await accountsFor(ownerDb(), user.id);

  return (
    <Screen screen={{ screen: "shell" }}>
      <div className="flex flex-col gap-6">
        <AccountList accounts={accounts} />

        <Link
          href="/accounts/categories"
          className="flex items-center gap-3 rounded-xl border bg-card p-4 transition-colors hover:bg-accent"
        >
          <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-secondary">
            <Tags className="size-[18px]" aria-hidden />
          </span>
          <span className="flex flex-1 flex-col">
            <span className="font-medium">Categories</span>
            <span className="text-caption text-muted-foreground">Rename, merge and archive</span>
          </span>
          <ChevronRight className="size-4 text-muted-foreground" aria-hidden />
        </Link>

        <p className="text-center text-caption text-muted-foreground">
          Tab reads your accounts through <Term name="plaid" />. It can&apos;t move money, and your bank password never
          reaches Tab.
        </p>

        <SignOutButton />
      </div>
    </Screen>
  );
}
