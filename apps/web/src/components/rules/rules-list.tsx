"use client";

import { ChevronRight } from "lucide-react";
import Link from "next/link";

import { HistoryList } from "@/components/history-list";
import { Term } from "@/components/info-tip";
import { PageHeader } from "@/components/page-header";
import { formatCount } from "@/lib/counts";
import { useTabView } from "@/lib/tab/store";

/**
 * Screen 5, Accounts & settings › Rules: each rule's payee, what it sets, where, and how many payments it answers now.
 * A rule is made from a payment (change its type or category, then "every … payment"); each opens its page.
 */
export function RulesList() {
  const tab = useTabView();
  const rules = tab.rules ?? [];
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Rules" back={{ href: "/accounts", label: "Accounts & settings" }} />
      <p className="-mt-3 text-muted-foreground">
        Each <Term name="rule" label="rule" /> sets the type or category for one payee, on payments you haven&apos;t changed yourself.
      </p>

      {rules.length === 0 ? (
        <p data-testid="rules-empty" className="rounded-2xl border bg-card p-4 text-muted-foreground">
          No rules yet.
        </p>
      ) : (
        <ul aria-label="Your rules" className="divide-y overflow-hidden rounded-2xl border bg-card">
          {rules.map((rule) => (
            <li key={rule.id}>
              <Link
                href={`/accounts/rules/${encodeURIComponent(rule.id)}`}
                data-testid="rule-row"
                className="flex min-h-15 items-center gap-3 px-4 py-3 transition-colors outline-none hover:bg-accent focus-visible:bg-accent"
              >
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="truncate font-medium">{rule.payee}</span>
                  <span className="truncate text-caption">{rule.sets}</span>
                  <span className="truncate text-caption text-muted-foreground tabular-nums">
                    {rule.scope} · {formatCount(rule.answers)} {rule.answers === 1 ? "payment" : "payments"}
                  </span>
                </span>
                <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      )}

      <p className="text-caption text-muted-foreground">
        Make a rule from any payment: change its type or category, then pick &ldquo;every … payment&rdquo;.
      </p>

      <section aria-labelledby="rule-history" className="flex flex-col gap-2">
        <h2 id="rule-history" className="px-1 text-caption font-medium text-muted-foreground">
          Recent changes
        </h2>
        <HistoryList about="rules" limit={5} empty="No changes to your rules yet." />
      </section>
    </div>
  );
}
