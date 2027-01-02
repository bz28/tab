// @vitest-environment happy-dom
import { act, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { expect, test, vi } from "vitest";

import type { Purchase } from "@/lib/labels/lists";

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
          payment={{ id: "p", name: "Alex Chen", left: 2000, date: "2026-12-31" }}
          sender={{ person: "alex" }}
          purchases={[purchase("wf", "Whole Foods"), purchase("lt", "Los Tacos No. 1")]}
          balances={[]}
          people={[{ id: "alex", name: "Alex Chen" }]}
          onAsked={onAsked}
          onEdit={onEdit}
          inQueue
          initial={{ picked: [{ id: "wf", text: "20.00" }] }}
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
        payment={{ id: "p", name: "Sam Park", left: 3000, date: "2026-12-31" }}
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

test("X1 no one said yet: no purchase list at all, and nothing it could save; it asks who sent it", async () => {
  const el = document.createElement("div");
  document.body.append(el);
  const root = createRoot(el);
  const onAsked = vi.fn();
  await act(async () =>
    root.render(
      <TodayProvider today="2026-12-31">
        <PaidBackFor payment={{ id: "p", name: "Mobile deposit", left: 50000, date: "2026-12-31" }} sender={null} purchases={[purchase("wf", "Whole Foods")]} balances={[]} people={[]} onAsked={onAsked} inQueue />
      </TodayProvider>,
    ),
  );
  expect(el.querySelector('[data-testid="purchase"]')).toBeNull();
  expect(el.textContent).not.toContain("pay you back for");
  expect(onAsked.mock.calls.at(-1)?.[0]).toMatchObject({ problem: "Who is this? Pick who sent it first", picked: false });
  await act(async () => root.unmount());
  el.remove();
});

test("S16 outside To review a drafted share can't be ticked: nothing links to it", async () => {
  const el = document.createElement("div");
  document.body.append(el);
  const root = createRoot(el);
  const onAsked = vi.fn();
  const dinner = { ...purchase("dl", "Dinner at Lupa"), owedBy: { sam: 4500 }, drafted: ["sam"] };
  await act(async () =>
    root.render(
      <TodayProvider today="2026-12-31">
        <PaidBackFor payment={{ id: "p", name: "Sam Park", left: 3000, date: "2026-12-31" }} sender={{ person: "sam" }} purchases={[dinner]} balances={[]} people={[{ id: "sam", name: "Sam Park" }]} onAsked={onAsked} inQueue={false} />
      </TodayProvider>,
    ),
  );
  await act(async () => (el.querySelector('[data-testid="purchase"] [role="checkbox"]') as HTMLElement).click());
  expect(el.querySelector('[data-testid="purchase"] [role="checkbox"]')?.getAttribute("aria-checked")).toBe("false");
  const last = onAsked.mock.calls.at(-1)?.[0] as { change?: unknown; problem?: string };
  expect(last.change).toBeUndefined();
  expect(last.problem).toBeTruthy();
  await act(async () => root.unmount());
  el.remove();
});

test("X2 a sender's open shares come newest first, none ticked; every purchase a page at a time, a pick past the page still shown", async () => {
  const el = document.createElement("div");
  document.body.append(el);
  const root = createRoot(el);
  const old = { ...purchase("ip", "Ippudo"), date: "2025-01-14", owedBy: { alex: 4000 } };
  const tacos = { ...purchase("lt", "Los Tacos No. 1"), date: "2026-12-10", owedBy: { alex: 4000 } };
  // 30 more purchases, newest first, the oldest (Shop 30) the one a drafted answer picked.
  const more = Array.from({ length: 30 }, (_, i) => ({ ...purchase(`s${i + 1}`, `Shop ${i + 1}`), date: `2026-11-${String(30 - i).padStart(2, "0")}` }));
  await act(async () =>
    root.render(
      <TodayProvider today="2026-12-31">
        <PaidBackFor
          payment={{ id: "p", name: "Alex Chen", left: 4000, date: "2026-12-31" }}
          sender={{ person: "alex" }}
          purchases={[tacos, ...more, old]}
          balances={[]}
          people={[{ id: "alex", name: "Alex Chen" }]}
          onAsked={vi.fn()}
          inQueue
          initial={{ picked: [{ id: "s30", text: "10.00" }] }}
        />
      </TodayProvider>,
    ),
  );
  const open = [...el.querySelectorAll('[data-testid="open-shares"] [data-testid="purchase"]')];
  expect(open.map((l) => l.querySelector(".font-medium")?.textContent)).toEqual(["Los Tacos No. 1", "Ippudo"]);
  expect(open.map((l) => l.querySelector('[role="checkbox"]')?.getAttribute("aria-checked"))).toEqual(["false", "false"]);
  // The year shows on a share from another year.
  expect(open[1]?.textContent).toContain("2025");
  const all = () => [...el.querySelectorAll('[data-testid="purchases"] [data-testid="purchase"]')];
  // 25 a page, plus the pick from further back.
  expect(all()).toHaveLength(26);
  expect(all().at(-1)?.textContent).toContain("Shop 30");
  // The next page is Shop 26 to Shop 30, and Shop 30 already shows: 4 more, as it says.
  const more5 = [...el.querySelectorAll("button")].find((b) => b.textContent === "Show 4 more");
  expect(more5).toBeTruthy();
  await act(async () => more5?.click());
  expect(all()).toHaveLength(30);
  expect([...el.querySelectorAll("button")].some((b) => b.textContent?.startsWith("Show "))).toBe(false);
  await act(async () => root.unmount());
  el.remove();
});

test("S16 a drafted share's 'not saved yet' says so right under the line you tapped, wherever it sits", async () => {
  const el = document.createElement("div");
  document.body.append(el);
  const root = createRoot(el);
  const dinner = { ...purchase("dl", "Dinner at Lupa"), date: "2026-12-27", owedBy: { sam: 4500 }, drafted: ["sam"] };
  const bar = { ...purchase("bg", "Bar Goto"), date: "2026-12-31", owedBy: { sam: 2000 } };
  await act(async () =>
    root.render(
      <TodayProvider today="2026-12-31">
        <PaidBackFor
          payment={{ id: "p", name: "Sam Park", left: 3000, date: "2026-12-31" }}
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
  // Newest first: Bar Goto (Dec 31), then the drafted dinner (Dec 27).
  expect(lines.map((l) => l.textContent?.includes("Dinner at Lupa"))).toEqual([false, true]);
  await act(async () => (lines[1]?.querySelector('[role="checkbox"]') as HTMLElement).click());
  const alert = el.querySelector('[role="alert"]');
  expect(alert?.textContent).toContain("not saved yet");
  expect(alert?.closest('[data-testid="purchase"]')).toBe(lines[1]);
  await act(async () => root.unmount());
  el.remove();
});

test("X2 Show N more says exactly what the next page adds: picks always show and never count, so the rest page by themselves", async () => {
  const el = document.createElement("div");
  document.body.append(el);
  const root = createRoot(el);
  // 60 purchases, newest first; a drafted answer picked the 31st.
  const all = Array.from({ length: 60 }, (_, i) => ({ ...purchase(`p${i}`, `Shop ${i}`), date: `2026-${String(12 - Math.floor(i / 28)).padStart(2, "0")}-${String(28 - (i % 28)).padStart(2, "0")}` }));
  await act(async () =>
    root.render(
      <TodayProvider today="2026-12-31">
        <PaidBackFor payment={{ id: "p", name: "Sam Park", left: 1000, date: "2026-12-31" }} sender={{ person: "sam" }} purchases={all} balances={[]} people={[{ id: "sam", name: "Sam Park" }]} onAsked={vi.fn()} inQueue initial={{ picked: [{ id: "p30", text: "10.00" }] }} />
      </TodayProvider>,
    ),
  );
  const lines = () => el.querySelectorAll('[data-testid="purchases"] [data-testid="purchase"]').length;
  const button = () => [...el.querySelectorAll("button")].find((b) => b.textContent?.startsWith("Show "));
  expect(lines()).toBe(26);
  expect(button()?.textContent).toBe("Show 25 more");
  await act(async () => button()?.click());
  expect(lines()).toBe(51);
  expect(button()?.textContent).toBe("Show 9 more");
  await act(async () => button()?.click());
  expect(lines()).toBe(60);
  expect(button()).toBeUndefined();
  await act(async () => root.unmount());
  el.remove();
});

test("X2 a whole page of picks never hides the rest: 25 drafted picks at 26-50 still leave Show more for what's past them", async () => {
  const el = document.createElement("div");
  document.body.append(el);
  const root = createRoot(el);
  const all = Array.from({ length: 60 }, (_, i) => ({ ...purchase(`p${i}`, `Shop ${i}`), amount: 100, yours: 100, date: `2026-${String(12 - Math.floor(i / 28)).padStart(2, "0")}-${String(28 - (i % 28)).padStart(2, "0")}` }));
  const picked = Array.from({ length: 25 }, (_, i) => ({ id: `p${i + 25}`, text: "1.00" }));
  await act(async () =>
    root.render(
      <TodayProvider today="2026-12-31">
        <PaidBackFor payment={{ id: "p", name: "Sam Park", left: 2500, date: "2026-12-31" }} sender={{ person: "sam" }} purchases={all} balances={[]} people={[{ id: "sam", name: "Sam Park" }]} onAsked={vi.fn()} inQueue initial={{ picked }} />
      </TodayProvider>,
    ),
  );
  const lines = () => el.querySelectorAll('[data-testid="purchases"] [data-testid="purchase"]').length;
  const button = () => [...el.querySelectorAll("button")].find((b) => b.textContent?.startsWith("Show "));
  expect(lines()).toBe(50);
  expect(button()?.textContent).toBe("Show 10 more");
  await act(async () => button()?.click());
  expect(lines()).toBe(60);
  await act(async () => root.unmount());
  el.remove();
});

test("X2 a tick never moves what's on screen: no line appears or drops out at the bottom, and a line you untick stays", async () => {
  const el = document.createElement("div");
  document.body.append(el);
  const root = createRoot(el);
  const all = Array.from({ length: 30 }, (_, i) => ({ ...purchase(`p${i}`, `Shop ${i}`), amount: 100, yours: 100, date: `2026-12-${String(30 - i).padStart(2, "0")}` }));
  await act(async () =>
    root.render(
      <TodayProvider today="2026-12-31">
        <PaidBackFor payment={{ id: "p", name: "Sam Park", left: 5000, date: "2026-12-31" }} sender={{ person: "sam" }} purchases={all} balances={[]} people={[{ id: "sam", name: "Sam Park" }]} onAsked={vi.fn()} inQueue />
      </TodayProvider>,
    ),
  );
  const names = () => [...el.querySelectorAll('[data-testid="purchases"] [data-testid="purchase"]')].map((l) => l.querySelector(".font-medium")?.textContent);
  const tap = async (name: string) =>
    act(async () => ([...el.querySelectorAll('[data-testid="purchases"] [data-testid="purchase"]')].find((l) => l.querySelector(".font-medium")?.textContent === name)?.querySelector('[role="checkbox"]') as HTMLElement).click());
  const before = names();
  expect(before).toHaveLength(25);
  await tap("Shop 0");
  expect(names()).toEqual(before);
  expect([...el.querySelectorAll("button")].find((b) => b.textContent?.startsWith("Show "))?.textContent).toBe("Show 5 more");
  await tap("Shop 24");
  await tap("Shop 0");
  await tap("Shop 24");
  expect(names()).toEqual(before);
  await act(async () => root.unmount());
  el.remove();
});

test("X2 unticking a pick past the first page keeps its line, unticked, where it was", async () => {
  const el = document.createElement("div");
  document.body.append(el);
  const root = createRoot(el);
  const all = Array.from({ length: 60 }, (_, i) => ({ ...purchase(`p${i}`, `Shop ${i}`), amount: 100, yours: 100, date: `2026-${String(12 - Math.floor(i / 28)).padStart(2, "0")}-${String(28 - (i % 28)).padStart(2, "0")}` }));
  await act(async () =>
    root.render(
      <TodayProvider today="2026-12-31">
        <PaidBackFor payment={{ id: "p", name: "Sam Park", left: 100, date: "2026-12-31" }} sender={{ person: "sam" }} purchases={all} balances={[]} people={[{ id: "sam", name: "Sam Park" }]} onAsked={vi.fn()} inQueue initial={{ picked: [{ id: "p40", text: "1.00" }] }} />
      </TodayProvider>,
    ),
  );
  const lines = () => [...el.querySelectorAll('[data-testid="purchases"] [data-testid="purchase"]')];
  const names = () => lines().map((l) => l.querySelector(".font-medium")?.textContent);
  const button = () => [...el.querySelectorAll("button")].find((b) => b.textContent?.startsWith("Show "))?.textContent;
  const before = names();
  expect(before.at(-1)).toBe("Shop 40");
  const label = button();
  await act(async () => (lines().at(-1)?.querySelector('[role="checkbox"]') as HTMLElement).click());
  expect(names()).toEqual(before);
  expect(lines().at(-1)?.querySelector('[role="checkbox"]')?.getAttribute("aria-checked")).toBe("false");
  expect(button()).toBe(label);
  await act(async () => root.unmount());
  el.remove();
});

test("X5 purchases after the money came in fold under Later purchases, with their count; up to its day come first, newest first; a pick among the later ones keeps them open", async () => {
  const el = document.createElement("div");
  document.body.append(el);
  const root = createRoot(el);
  const dated = (id: string, name: string, date: string) => ({ ...purchase(id, name), date });
  const all = [dated("pend", "Pending dinner", "2026-12-31"), dated("after", "Lilia", "2026-12-29"), dated("same", "Carbone", "2026-12-28"), dated("wf", "Whole Foods", "2026-12-08")];
  const onAsked = vi.fn();
  await act(async () =>
    root.render(
      <TodayProvider today="2026-12-31">
        <PaidBackFor payment={{ id: "p", name: "Sean Diaz", left: 4700, date: "2026-12-28" }} sender={{ name: "Sean Diaz" }} purchases={all} balances={[]} people={[]} onAsked={onAsked} inQueue />
      </TodayProvider>,
    ),
  );
  const names = (sel: string) => [...el.querySelectorAll(`${sel} [data-testid="purchase"]`)].map((l) => l.querySelector(".font-medium")?.textContent);
  // Up to the payment's own day (that day included), newest first.
  expect(names('[data-testid="purchases"]')).toEqual(["Carbone", "Whole Foods"]);
  const later = el.querySelector('[data-testid="later-purchases"]');
  const toggle = later?.querySelector("button[aria-expanded]") as HTMLButtonElement;
  expect(toggle.textContent).toContain("Later purchases · 2");
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
  expect(names('[data-testid="later-purchases"]')).toEqual([]);
  await act(async () => toggle.click());
  expect(names('[data-testid="later-purchases"]')).toEqual(["Pending dinner", "Lilia"]);
  // Tick one: it stays open, even when you tap the header again.
  const lilia = [...el.querySelectorAll('[data-testid="later-purchases"] [data-testid="purchase"]')].find((l) => l.textContent?.includes("Lilia"));
  await act(async () => (lilia?.querySelector('[role="checkbox"]') as HTMLElement).click());
  await act(async () => toggle.click());
  expect(toggle.getAttribute("aria-expanded")).toBe("true");
  expect(onAsked).toHaveBeenLastCalledWith(expect.objectContaining({ change: expect.objectContaining({ picks: [{ rowId: "after", amount: 4700 }] }) }));
  await act(async () => root.unmount());
  el.remove();
});

test("X5 a filter looks in the later purchases too, and says where a match is", async () => {
  const el = document.createElement("div");
  document.body.append(el);
  const root = createRoot(el);
  const all = [{ ...purchase("after", "Lilia"), date: "2026-12-29" }, { ...purchase("wf", "Whole Foods"), date: "2026-12-08" }];
  await act(async () =>
    root.render(
      <TodayProvider today="2026-12-31">
        <PaidBackFor payment={{ id: "p", name: "Sean Diaz", left: 4700, date: "2026-12-28" }} sender={{ name: "Sean Diaz" }} purchases={all} balances={[]} people={[]} onAsked={vi.fn()} inQueue />
      </TodayProvider>,
    ),
  );
  const input = el.querySelector('input[type="search"]') as HTMLInputElement;
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  await act(async () => {
    setter?.call(input, "lil");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  expect(el.textContent).toContain("None up to this day: see Later purchases, below.");
  expect(el.querySelector('[data-testid="later-purchases"] button')?.textContent).toContain("Later purchases · 1");
  await act(async () => root.unmount());
  el.remove();
});

test("X7 with nothing open from before Tab, 'What Sean owed before Tab' is a line: ticking it takes what's left, as owed before Tab; with a balance open it's that balance instead", async () => {
  const el = document.createElement("div");
  document.body.append(el);
  const root = createRoot(el);
  const onAsked = vi.fn();
  await act(async () =>
    root.render(
      <TodayProvider today="2026-12-31">
        <PaidBackFor payment={{ id: "p", name: "Sean Diaz", left: 4700, date: "2026-12-28" }} sender={{ name: "Sean Diaz" }} purchases={[purchase("wf", "Whole Foods")]} balances={[]} people={[]} onAsked={onAsked} inQueue />
      </TodayProvider>,
    ),
  );
  const line = el.querySelector('[data-testid="before-tab"] [data-testid="purchase"]');
  expect(line?.textContent).toContain("What Sean owed before Tab");
  expect(line?.textContent).toContain("Adds it to Sean's page");
  await act(async () => (line?.querySelector('[role="checkbox"]') as HTMLElement).click());
  expect(onAsked).toHaveBeenLastCalledWith({
    change: { kind: "paidBackFor", paymentRowId: "p", from: { name: "Sean Diaz" }, picks: [{ beforeTab: true, amount: 4700 }] },
    words: "Sean paid you back $47.00 for what Sean owed before Tab",
    picked: true,
    short: 0,
    paysOwed: 0,
  });
  // Sam has $20.00 open from before Tab: that's the line, no second one.
  await act(async () =>
    root.render(
      <TodayProvider today="2026-12-31">
        <PaidBackFor payment={{ id: "p", name: "Sam Park", left: 2000, date: "2026-12-28" }} sender={{ person: "sam" }} purchases={[]} balances={[{ id: "b1", person: "sam", date: "2026-10-01", open: 2000 }]} people={[{ id: "sam", name: "Sam Park" }]} onAsked={onAsked} inQueue />
      </TodayProvider>,
    ),
  );
  expect(el.querySelector('[data-testid="before-tab"]')).toBeNull();
  expect(el.querySelector('[data-testid="open-shares"]')?.textContent).toContain("What Sam owed before Tab");
  await act(async () => root.unmount());
  el.remove();
});

test("AA7 more on a purchase than the write path takes is said by the button before Save, and the picks' 'Pays it off' shows on what they owe", async () => {
  const onAsked = vi.fn();
  const el = document.createElement("div");
  document.body.append(el);
  const root = createRoot(el);
  // Alex owes $40.00 on Los Tacos; Whole Foods is all yours ($86.40). $150.00 came in.
  const tacos = { ...purchase("lt", "Los Tacos No. 1"), amount: 12000, yours: 8000, owedBy: { alex: 4000 } };
  const render = (picked: { id: string; text: string | null }[]) =>
    act(async () =>
      root.render(
        <TodayProvider today="2026-12-31">
          <PaidBackFor
            key={JSON.stringify(picked)}
            payment={{ id: "p", name: "Alex Chen", left: 15000, date: "2026-12-31" }}
            sender={{ person: "alex" }}
            purchases={[purchase("wf", "Whole Foods"), tacos]}
            balances={[]}
            people={[{ id: "alex", name: "Alex Chen" }]}
            onAsked={onAsked}
            inQueue
            initial={{ picked }}
          />
        </TodayProvider>,
      ),
    );
  await render([{ id: "lt", text: null }, { id: "wf", text: "109.45" }]);
  // $109.45 on Whole Foods is $23.05 more than your part of it: the write path would refuse it, so it's said now.
  expect(onAsked.mock.calls.at(-1)?.[0]).toMatchObject({ problem: "That's $23.05 more than your part of Whole Foods", picked: true });
  const line = [...el.querySelectorAll('[data-testid="purchase"]')].find((li) => li.textContent?.includes("Los Tacos"));
  expect(line?.querySelector('[data-testid="pays"]')?.textContent).toBe("Pays it off");
  // Within your part: it saves, leaving the rest, and what it takes off what Alex owes is the $40.00 open on Los Tacos.
  await render([{ id: "lt", text: "30.00" }, { id: "wf", text: "86.40" }]);
  expect(onAsked.mock.calls.at(-1)?.[0]).toMatchObject({ picked: true, short: 3360, paysOwed: 3000, change: { kind: "paidBackFor", leaveRest: true, restIsIncome: false } });
  const part = [...el.querySelectorAll('[data-testid="purchase"]')].find((li) => li.textContent?.includes("Los Tacos"));
  expect(part?.querySelector('[data-testid="pays"]')?.textContent).toBe("Pays $30.00 of $40.00");
  await act(async () => root.unmount());
  el.remove();
});

test("AA7 on a purchase with a refund, more than what the sender owes on it is said before Save, as the write path would refuse it", async () => {
  const onAsked = vi.fn();
  const el = document.createElement("div");
  document.body.append(el);
  const root = createRoot(el);
  // Alex owes $20.00 on Carbone, which has a refund; your part is $40.00. $50.00 came in; $30.00 typed on it.
  const carbone = { ...purchase("cb", "Carbone"), amount: 6000, yours: 4000, owedBy: { alex: 2000 }, refunded: true };
  await act(async () =>
    root.render(
      <TodayProvider today="2026-12-31">
        <PaidBackFor
          payment={{ id: "p", name: "Alex Chen", left: 5000, date: "2026-12-31" }}
          sender={{ person: "alex" }}
          purchases={[carbone]}
          balances={[]}
          people={[{ id: "alex", name: "Alex Chen" }]}
          onAsked={onAsked}
          inQueue
          initial={{ picked: [{ id: "cb", text: "30.00" }] }}
        />
      </TodayProvider>,
    ),
  );
  const last = onAsked.mock.calls.at(-1)?.[0];
  expect(last).toMatchObject({ problem: "That's $10.00 more than Alex owes on Carbone: it has a refund, so a bigger share is set on its own screen", picked: true });
  expect(last).not.toHaveProperty("change");
  await act(async () => root.unmount());
  el.remove();
});

