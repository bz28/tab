// @vitest-environment happy-dom
import { act, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { expect, test, vi } from "vitest";

import type { Purchase } from "@/lib/labels/sheets";

import { TodayProvider } from "@/lib/tab/today";

import { PaidBackFor } from "./paid-back-for";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const purchase = (id: string, name: string): Purchase => ({ id, name, date: "2026-12-08", account: "Chase Sapphire", amount: 8640, yours: 8640, owedBy: {}, refunded: false, drafted: [] });

test("R11 the paid-back-for list says you edited it only when you do: never for what it opened with, even mounted twice (Strict Mode)", async () => {
  const onEdit = vi.fn();
  const onAsked = vi.fn();
  const el = document.createElement("div");
  document.body.append(el);
  const root = createRoot(el);
  await act(async () =>
    root.render(
      <StrictMode>
        <TodayProvider today="2026-12-31">
        <PaidBackFor
          payment={{ id: "p", name: "Alex Chen", left: 2000 }}
          sender={{ person: "alex" }}
          purchases={[purchase("wf", "Whole Foods"), purchase("lt", "Los Tacos No. 1")]}
          balances={[]}
          people={[{ id: "alex", name: "Alex Chen" }]}
          onAsked={onAsked}
          onEdit={onEdit}
          inQueue
          initial={{ picked: [{ id: "wf", text: "20.00" }], leaveRest: false }}
        />
        </TodayProvider>
      </StrictMode>,
    ),
  );
  // It reported what it opened with (more than once, in Strict Mode), and that is no edit.
  expect(onAsked).toHaveBeenCalled();
  expect(onEdit).not.toHaveBeenCalled();
  // You tick a purchase: that's an edit.
  const tacos = [...el.querySelectorAll('[data-testid="purchase"]')].find((li) => li.textContent?.includes("Los Tacos"));
  await act(async () => (tacos?.querySelector('[role="checkbox"]') as HTMLElement).click());
  expect(onEdit).toHaveBeenCalledTimes(1);
  await act(async () => root.unmount());
});

test("S15 filtering for a purchase that's in Sam's open shares says it's above, never that there's none", async () => {
  const el = document.createElement("div");
  document.body.append(el);
  const root = createRoot(el);
  const dinner = { ...purchase("dl", "Dinner at Lupa"), owedBy: { sam: 4500 } };
  await act(async () =>
    root.render(
      <TodayProvider today="2026-12-31">
      <PaidBackFor
        payment={{ id: "p", name: "Sam Park", left: 3000 }}
        sender={{ person: "sam" }}
        purchases={[dinner, purchase("wf", "Whole Foods")]}
        balances={[]}
        people={[{ id: "sam", name: "Sam Park" }]}
        onAsked={vi.fn()}
        inQueue
      />
      </TodayProvider>,
    ),
  );
  expect(el.querySelector('[data-testid="open-shares"]')?.textContent).toContain("Dinner at Lupa");
  const search = el.querySelector<HTMLInputElement>('input[aria-label="Find a purchase"]');
  if (!search) throw new Error("no search");
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(search, "dinner");
    search.dispatchEvent(new Event("input", { bubbles: true }));
  });
  expect(el.textContent).toContain("Only in Sam's open shares, above.");
  expect(el.textContent).not.toContain("No purchase named");
  await act(async () => root.unmount());
  el.remove();
});

test("S16 outside To review a drafted share ticked before you said who sent it drops out once it's theirs: nothing links to it", async () => {
  const el = document.createElement("div");
  document.body.append(el);
  const root = createRoot(el);
  const onAsked = vi.fn();
  const dinner = { ...purchase("dl", "Dinner at Lupa"), owedBy: { sam: 4500 }, drafted: ["sam"] };
  const props = { payment: { id: "p", name: "Sam Park", left: 3000 }, purchases: [dinner], balances: [], people: [{ id: "sam", name: "Sam Park" }], onAsked, inQueue: false };
  await act(async () => root.render(<TodayProvider today="2026-12-31"><PaidBackFor {...props} sender={null} /></TodayProvider>));
  await act(async () => (el.querySelector('[data-testid="purchase"] [role="checkbox"]') as HTMLElement).click());
  await act(async () => root.render(<TodayProvider today="2026-12-31"><PaidBackFor {...props} sender={{ person: "sam" }} /></TodayProvider>));
  expect(el.querySelector('[data-testid="purchase"] [role="checkbox"]')?.getAttribute("aria-checked")).toBe("false");
  const last = onAsked.mock.calls.at(-1)?.[0] as { change?: unknown; problem?: string };
  expect(last.change).toBeUndefined();
  expect(last.problem).toBeTruthy();
  await act(async () => root.unmount());
  el.remove();
});

test("S16 a drafted share's 'not saved yet' says so right under the line you tapped, before any newer open share", async () => {
  const el = document.createElement("div");
  document.body.append(el);
  const root = createRoot(el);
  const dinner = { ...purchase("dl", "Dinner at Lupa"), date: "2026-12-27", owedBy: { sam: 4500 }, drafted: ["sam"] };
  const bar = { ...purchase("bg", "Bar Goto"), date: "2026-12-31", owedBy: { sam: 2000 } };
  await act(async () =>
    root.render(
      <TodayProvider today="2026-12-31">
        <PaidBackFor
          payment={{ id: "p", name: "Sam Park", left: 3000 }}
          sender={{ person: "sam" }}
          purchases={[bar, dinner]}
          balances={[]}
          people={[{ id: "sam", name: "Sam Park" }]}
          onAsked={vi.fn()}
          inQueue={false}
          reviewHref={() => "/review?row=dl"}
        />
      </TodayProvider>,
    ),
  );
  const lines = [...el.querySelectorAll('[data-testid="open-shares"] [data-testid="purchase"]')];
  expect(lines.map((l) => l.textContent?.includes("Dinner at Lupa"))).toEqual([true, false]);
  await act(async () => (lines[0]?.querySelector('[role="checkbox"]') as HTMLElement).click());
  const alert = el.querySelector('[role="alert"]');
  expect(alert?.textContent).toContain("not saved yet");
  expect(alert?.closest('[data-testid="purchase"]')).toBe(lines[0]);
  await act(async () => root.unmount());
  el.remove();
});
