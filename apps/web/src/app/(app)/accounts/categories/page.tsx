import type { Metadata } from "next";

import { PageHeader } from "@/components/page-header";
import { EmptyState } from "@/components/states";

export const metadata: Metadata = { title: "Categories · Tab" };

// Placeholder: renaming, merging and archiving arrive in PR 8.
export default function CategoriesPage() {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Categories" back={{ href: "/accounts", label: "Accounts" }} />
      <EmptyState title="Your categories show here">
        <p>Rename, merge and archive them, and choose which of yours each bank category becomes.</p>
      </EmptyState>
    </div>
  );
}
