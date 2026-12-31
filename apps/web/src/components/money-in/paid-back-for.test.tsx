// @vitest-environment happy-dom
import { act, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { expect, test, vi } from "vitest";

import type { Purchase } from "@/lib/labels/sheets";

import { TodayProvider } from "@/lib/tab/today";

import { PaidBackFor } from "./paid-back-for";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const purchase = (id: string, name: string): Purchase => ({ id, name, date: "2026-12-08", account: "Chase Sapphire", amount: 8640, yours: 8640, owedBy: {}, refunded: false });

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
          from="Alex Chen"
          purchases={[purchase("wf", "Whole Foods"), purchase("lt", "Los Tacos No. 1")]}
          balances={[]}
          people={[{ id: "alex", name: "Alex Chen" }]}
          onAsked={onAsked}
          onEdit={onEdit}
          initial={{ name: "Alex Chen", picked: [{ id: "wf", text: "20.00" }], leaveRest: false }}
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
