// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, test } from "vitest";

import { MerchantTile } from "@/components/avatar";

import { CardHead, MainButton } from "./parts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const render = async (node: React.ReactNode) => {
  const el = document.createElement("div");
  document.body.append(el);
  const root = createRoot(el);
  await act(async () => root.render(node));
  const html = el.querySelector('[data-slot="merchant-tile"]')?.outerHTML;
  await act(async () => root.unmount());
  el.remove();
  return html;
};

test("X3 a card's tile is drawn from the row's name, the same as on every other screen, never from its heading's words", async () => {
  const name = "Zelle from Riley Stone";
  const head = await render(<CardHead name={name} title="Riley Stone paid you · Zelle" meta="Chase Checking" amount={2500} currency="USD" />);
  expect(head).toBe(await render(<MerchantTile name={name} size="lg" />));
  expect(head).not.toBe(await render(<MerchantTile name="Riley Stone paid you · Zelle" size="lg" />));
});

test("W15 the sticky button bar paints its backdrop on a layer of its own, never its own background: no seam at its edges at any zoom", async () => {
  const el = document.createElement("div");
  document.body.append(el);
  const root = createRoot(el);
  await act(async () => root.render(<MainButton onClick={() => undefined}>Just me · Next</MainButton>));
  const bar = el.querySelector('[data-testid="main-action"]')?.parentElement;
  const classes = (bar?.className ?? "").split(/\s+/);
  // A sticky box with a background of its own draws a hairline along its edges at 125% and 150% zoom (Chrome paints
  // the stuck layer at part-pixels): the backdrop lives on ::before, fading in over what scrolls under it.
  expect(classes).toContain("sticky");
  expect(classes.filter((c) => /^bg-/.test(c))).toEqual([]);
  expect(classes).toContain("before:from-background");
  await act(async () => root.unmount());
  el.remove();
});
