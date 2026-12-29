import Link from "next/link";

import { Term } from "@/components/info-tip";
import { PageHeader } from "@/components/page-header";
import { EmptyState } from "@/components/states";
import { Button } from "@/components/ui/button";

// Placeholder: the month at a glance arrives with People and Home (PR 10).
export default function HomePage() {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Home" />
      <EmptyState
        title="Your month shows here"
        action={
          <Button asChild variant="outline">
            <Link href="/accounts">Go to Accounts</Link>
          </Button>
        }
      >
        <p>
          <Term name="yourSpend" />, <Term name="totalPaid" label="total paid" /> and{" "}
          <Term name="owedToYou" label="owed to you" /> appear once your accounts sync.
        </p>
      </EmptyState>
    </div>
  );
}
