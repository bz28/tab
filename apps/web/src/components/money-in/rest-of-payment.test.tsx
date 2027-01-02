// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, test, vi } from "vitest";

import { RestOfPayment } from "./rest-of-payment";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Props = React.ComponentProps<typeof RestOfPayment>;

async function render(props: Partial<Props>) {
  const el = document.createElement("div");
  document.body.append(el);
  const root = createRoot(el);
  const all: Props = { status: { words: "Alex paid you back $20.00 for Lilia" }, tried: false, rest: 0, restIsIncome: false, onRestIsIncome: vi.fn(), ...props };
  await act(async () => root.render(<RestOfPayment {...all} />));
  return { el, done: async () => act(async () => root.unmount()).then(() => el.remove()) };
}

const radios = (el: HTMLElement) => [...el.querySelectorAll('[role="radio"]')].map((r) => `${r.textContent}:${r.getAttribute("aria-checked")}`);

test("AA6 the footer's states: a rest asks Leave it (the default) or Count it as income; none says what Save does; a problem is loud only once Save was pressed", async () => {
  // Something left after the picks: how much, and the one choice, Leave it ticked.
  const onRest = vi.fn();
  let { el, done } = await render({ status: { words: "Alex paid you back $89.45 for Lilia · $0.55 left on the payment" }, rest: 55, onRestIsIncome: onRest });
  expect(el.querySelector('[data-testid="rest-left"]')?.textContent).toBe("$0.55 left on the payment");
  expect(radios(el)).toEqual(["Leave it:true", "Count it as income:false"]);
  // The choice is the footer's line: Save's sentence waits for the notice it leaves.
  expect(el.querySelector('[data-testid="link-left"]')).toBeNull();
  await act(async () => (el.querySelector('[role="radio"][aria-checked="false"]') as HTMLElement).click());
  expect(onRest).toHaveBeenLastCalledWith(true);
  await done();

  ({ el, done } = await render({ rest: 55, restIsIncome: true }));
  expect(radios(el)).toEqual(["Leave it:false", "Count it as income:true"]);
  await done();

  // Adds up: no choice, just what Save does.
  ({ el, done } = await render({ rest: 0 }));
  expect(el.querySelectorAll('[role="radio"]')).toHaveLength(0);
  expect(el.querySelector('[data-testid="link-left"]')?.textContent).toBe("Alex paid you back $20.00 for Lilia");
  await done();

  // Something missing: said quietly, then as an alert once Save was pressed.
  ({ el, done } = await render({ status: { problem: "$10.00 over: it can't cover more than came in" } }));
  expect(el.querySelector('[data-testid="link-problem"]')?.getAttribute("role")).toBeNull();
  await done();
  ({ el, done } = await render({ status: { problem: "$10.00 over: it can't cover more than came in" }, tried: true }));
  expect(el.querySelector('[data-testid="link-problem"]')?.getAttribute("role")).toBe("alert");
  await done();
  // Something left, but an amount is wrong: what's wrong is the line, and nothing is asked about the rest until it's fixed.
  ({ el, done } = await render({ status: { problem: "That's $23.05 more than your part of Whole Foods" }, rest: 55 }));
  expect(el.querySelector('[data-testid="link-problem"]')?.textContent).toBe("That's $23.05 more than your part of Whole Foods");
  expect(el.querySelectorAll('[role="radio"]')).toHaveLength(0);
  await done();
});

test("AA6 the footer says what the sender owes you after Save, beside what they owe now, only when Save changes it", async () => {
  let { el, done } = await render({ owes: { first: "Alex", now: 2371, after: 371 } });
  const line = el.querySelector('[data-testid="owes-after"]');
  expect(line?.textContent).toContain("After Save, Alex owes you");
  expect(line?.querySelector("s")?.textContent).toBe("$23.71");
  expect(line?.textContent).toContain("$3.71");
  await done();
  ({ el, done } = await render({ owes: { first: "Alex", now: 2371, after: 2371 } }));
  expect(el.querySelector('[data-testid="owes-after"]')?.textContent).toBe("Alex owes you$23.71");
  expect(el.querySelector('[data-testid="owes-after"] s')).toBeNull();
  await done();
  ({ el, done } = await render({ owes: null }));
  expect(el.querySelector('[data-testid="owes-after"]')).toBeNull();
  await done();
});
