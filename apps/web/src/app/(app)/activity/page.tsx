import type { Metadata } from "next";

import { Term } from "@/components/info-tip";
import { PageHeader } from "@/components/page-header";
import { EmptyState } from "@/components/states";

export const metadata: Metadata = { title: "Activity · Tab" };

// Placeholder: the list of rows and To review arrive in PR 8.
export default function ActivityPage() {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Activity" />
      <EmptyState title="No rows yet">
        <p>
          Every <Term name="row" label="row" /> from your banks and Venmo lands here. New ones wait in{" "}
          <Term name="toReview" /> until you check them.
        </p>
      </EmptyState>
    </div>
  );
}
