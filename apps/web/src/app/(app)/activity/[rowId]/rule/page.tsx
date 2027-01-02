import type { Metadata } from "next";

import { Screen } from "@/components/app-shell/screen";
import { RulePreviewScreen } from "@/components/rules/rule-preview";
import { setsFrom } from "@/lib/tab/rule-words";
import { backHref } from "@/lib/back";
import { ruleScreen } from "@/lib/server/labels/sheets";

export const metadata: Metadata = { title: "Rule preview · Tab" };

type Query = { only?: string | string[]; type?: string | string[]; category?: string | string[]; back?: string | string[] };

/**
 * Screen 2, a rule's preview: every payment it would change (from → to), and the ones you changed yourself, which
 * stay. Worked out on the server exactly as the write path would make the rule; Apply makes it.
 */
export default async function RulePreviewPage({ params, searchParams }: { params: Promise<{ rowId: string }>; searchParams: Promise<Query> }) {
  const { rowId } = await params;
  const id = decodeURIComponent(rowId);
  const query = await searchParams;
  const back = backHref(query.back, `/activity/${encodeURIComponent(id)}`);
  const sets = setsFrom(query);
  const onlyAccount = query.only === "1";
  const preview = sets ? await ruleScreen({ kind: "makeRule", rowId: id, onlyAccount, sets }) : "That isn't a rule Tab knows";
  return (
    <Screen screen={{ screen: "row", rowId: id }}>
      <RulePreviewScreen rowId={id} onlyAccount={onlyAccount} sets={sets} preview={preview} back={back} />
    </Screen>
  );
}
