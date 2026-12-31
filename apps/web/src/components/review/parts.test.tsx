// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, test } from "vitest";

import { MerchantTile } from "@/components/avatar";

import { CardHead } from "./parts";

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

test("V3 a card's tile is drawn from the row's name, the same as on every other screen, never from its heading's words", async () => {
  const name = "Zelle from Riley Stone";
  const head = await render(<CardHead name={name} title="Riley Stone paid you · Zelle" meta="Chase Checking" amount={2500} currency="USD" />);
  expect(head).toBe(await render(<MerchantTile name={name} size="lg" />));
  expect(head).not.toBe(await render(<MerchantTile name="Riley Stone paid you · Zelle" size="lg" />));
});
