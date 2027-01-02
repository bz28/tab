import type { Metadata } from "next";

import { Screen } from "@/components/app-shell/screen";
import { RulePage } from "@/components/rules/rule-page";
import { backHref } from "@/lib/back";

export const metadata: Metadata = { title: "Rule · Tab" };

/** Screen 6: one rule, to edit or delete. `?back=` is where its back link goes (a payment's screen, else Rules). */
export default async function RuleRoute({ params, searchParams }: { params: Promise<{ ruleId: string }>; searchParams: Promise<{ back?: string | string[] }> }) {
  const { ruleId } = await params;
  const { back } = await searchParams;
  const id = decodeURIComponent(ruleId);
  const href = backHref(back, "/accounts/rules");
  return (
    <Screen screen={{ screen: "rule", id }}>
      <RulePage ruleId={id} back={{ href, label: href === "/accounts/rules" ? "Rules" : "Back" }} />
    </Screen>
  );
}
