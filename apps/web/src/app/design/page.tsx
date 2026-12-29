import type { Metadata } from "next";

import { Term } from "@/components/info-tip";
import { Money } from "@/components/money";
import { RowBadge, type RowBadgeKind } from "@/components/row-badge";
import { EmptyState, ErrorState, LoadingState } from "@/components/states";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = { title: "Design system · Tab" };

// Every building block on one page, with made-up December numbers, so screens
// built later reuse them and a screenshot test catches a change to any of them.
const badges: RowBadgeKind[] = [
  { kind: "justMe" },
  { kind: "split", people: 3 },
  { kind: "notMine" },
  { kind: "payback" },
  { kind: "transfer" },
  { kind: "pending" },
  { kind: "left", cents: 1000 },
];

const sampleRows: { name: string; cents: number; badge: RowBadgeKind }[] = [
  { name: "Ticketmaster", cents: -20000, badge: { kind: "split", people: 3 } },
  { name: "Alex · Venmo", cents: 15000, badge: { kind: "payback" } },
  { name: "Whole Foods", cents: -8640, badge: { kind: "justMe" } },
  { name: "Sam · Venmo", cents: 16000, badge: { kind: "left", cents: 1000 } },
];

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-caption font-medium tracking-wide text-muted-foreground uppercase">{title}</h2>
      {children}
    </section>
  );
}

export default function DesignPage() {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-col gap-10 px-4 py-8 md:px-10 md:py-12">
      <h1 className="text-heading font-semibold tracking-tight">Design system</h1>

      <Section title="Type">
        <p className="text-display font-semibold tracking-tight">
          <Money cents={234000} wholeDollars />
        </p>
        <p className="text-heading font-semibold">Heading</p>
        <p className="text-title font-semibold">Title</p>
        <p className="text-body">Body: what things really cost you.</p>
        <p className="text-caption text-muted-foreground">Caption: synced Dec 28, 10:52 PM</p>
      </Section>

      <Section title="Color">
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
          {[
            ["Accent", "bg-primary"],
            ["Grey", "bg-muted-foreground"],
            ["Surface", "bg-secondary"],
            ["Good", "bg-positive"],
            ["Attention", "bg-attention"],
            ["Bad", "bg-destructive"],
          ].map(([name, swatch]) => (
            <div key={name} className="flex flex-col gap-1">
              <div className={`h-12 rounded-lg ${swatch}`} />
              <span className="text-caption text-muted-foreground">{name}</span>
            </div>
          ))}
        </div>
      </Section>

      <Section title="Money">
        <div className="flex flex-col gap-1 rounded-xl border bg-card p-4">
          <p className="text-caption text-muted-foreground">
            <Money cents={234000} wholeDollars /> <Term name="yourSpend" label="your spend" /> ·{" "}
            <Money cents={391000} wholeDollars />{" "}
            <Term name="totalPaid" label="total paid" /> · <Money cents={157000} wholeDollars />{" "}
            <Term name="paidForOthers" label="paid for others" />
          </p>
        </div>
        <ul className="divide-y rounded-xl border bg-card">
          {sampleRows.map((row) => (
            <li key={row.name} className="flex items-center justify-between gap-3 px-4 py-3">
              <span>{row.name}</span>
              <span className="flex items-center gap-2">
                <RowBadge badge={row.badge} />
                <Money cents={row.cents} signed colorIn className="w-20 text-right" />
              </span>
            </li>
          ))}
        </ul>
      </Section>

      <Section title="Row badges">
        <div className="flex flex-wrap gap-2">
          {badges.map((badge) => (
            <RowBadge key={badge.kind} badge={badge} />
          ))}
        </div>
      </Section>

      <Section title="Buttons">
        <div className="flex flex-wrap gap-2">
          <Button>Connect a bank</Button>
          <Button variant="outline">Reconnect</Button>
          <Button variant="secondary">Looks right</Button>
          <Button variant="ghost">Cancel</Button>
          <Button variant="destructive">Disconnect and delete</Button>
        </div>
      </Section>

      <Section title="Empty">
        <EmptyState title="No rows yet" action={<Button variant="outline">Go to Accounts</Button>}>
          <p>Every row from your banks and Venmo lands here.</p>
        </EmptyState>
      </Section>

      <Section title="Loading">
        <LoadingState rows={2} />
      </Section>

      <Section title="Error">
        <ErrorState title="This screen didn't load" action={<Button variant="outline">Try again</Button>}>
          <p>Nothing you changed was lost. Try again in a moment.</p>
        </ErrorState>
      </Section>
    </main>
  );
}
