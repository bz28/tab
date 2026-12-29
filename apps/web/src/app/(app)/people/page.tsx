import type { Metadata } from "next";

import { Term } from "@/components/info-tip";
import { PageHeader } from "@/components/page-header";
import { EmptyState } from "@/components/states";

export const metadata: Metadata = { title: "People · Tab" };

// Placeholder: each person's balance arrives with People and Home (PR 10).
export default function PeoplePage() {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="People" />
      <EmptyState title="No one here yet">
        <p>
          Split a row with someone and they show up here, with what you <Term name="paidForOthers" label="paid for them" />{" "}
          and what&apos;s <Term name="owedToYou" label="owed to you" />.
        </p>
      </EmptyState>
    </div>
  );
}
