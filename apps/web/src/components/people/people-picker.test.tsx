// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, test, vi } from "vitest";

import { PeoplePicker } from "./people-picker";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// Fake people only.
const people = ["Alex Chen", "Sam Park", "Jordan Lee", "Riley Fox", "Casey Moss", "Drew Hart"].map((name, i) => ({ id: `p${i}`, name }));

test("W12 the picker says how many faces it shows, by its own rule: See all, and anyone ticked then unticked, count", async () => {
  const shown = vi.fn();
  const el = document.createElement("div");
  document.body.append(el);
  const root = createRoot(el);
  let selected: string[] = [];
  const draw = () =>
    root.render(
      <PeoplePicker
        heading={<h3>Who was this for?</h3>}
        people={people}
        selected={selected}
        onToggle={(id) => {
          selected = selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id];
          draw();
        }}
        onAddNew={() => Promise.resolve({ ok: false, error: "no" })}
        lead={<span />}
        keys
        onFacesShown={shown}
      />,
    );
  await act(async () => draw());
  expect(shown).toHaveBeenLastCalledWith(4);
  const seeAll = [...el.querySelectorAll("button")].find((b) => b.textContent?.startsWith("See all"));
  await act(async () => seeAll?.click());
  expect(shown).toHaveBeenLastCalledWith(6);
  // Tick the 6th, show fewer, untick it: its face stays (kept), so 5 faces show.
  const drew = () => [...el.querySelectorAll('[data-face]')].find((b) => b.getAttribute("aria-label")?.startsWith("Drew Hart"));
  await act(async () => (drew() as HTMLElement).click());
  const fewer = [...el.querySelectorAll("button")].find((b) => b.textContent?.startsWith("Show fewer"));
  await act(async () => fewer?.click());
  await act(async () => (drew() as HTMLElement).click());
  expect(shown).toHaveBeenLastCalledWith(5);
  await act(async () => root.unmount());
  el.remove();
});
