import type { Metadata } from "next";

import { Screen } from "@/components/app-shell/screen";
import { RulesList } from "@/components/rules/rules-list";

export const metadata: Metadata = { title: "Rules · Tab" };

/** Screen 5: your payee rules, under Accounts & settings. */
export default function RulesPage() {
  return (
    <Screen screen={{ screen: "rules" }}>
      <RulesList />
    </Screen>
  );
}
