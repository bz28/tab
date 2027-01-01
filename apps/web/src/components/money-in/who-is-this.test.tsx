// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, test, vi } from "vitest";

import { WhoIsThis, type Sender } from "./who-is-this";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// Fake people only.
const people = [
  { id: "alex", name: "Alex Chen" },
  { id: "sam", name: "Sam Park" },
  { id: "jordan", name: "Jordan Lee" },
];

async function render(props: { sentAs: string; isName: boolean; sender: Sender | null; onChange?: (s: Sender) => void }) {
  const el = document.createElement("div");
  document.body.append(el);
  const root = createRoot(el);
  await act(async () => root.render(<WhoIsThis people={people} how={null} onChange={props.onChange ?? vi.fn()} {...props} />));
  return { el, done: async () => act(async () => root.unmount()).then(() => el.remove()) };
}

test("S14 a bank's own words picked as Sam: just From Sam Park, never a name Tab promises to remember", async () => {
  const { el, done } = await render({ sentAs: "Mobile deposit", isName: false, sender: { person: "sam" } });
  expect(el.textContent).toContain("From Sam Park");
  expect(el.textContent).not.toContain("Mobile deposit is");
  expect(el.textContent).not.toContain("Tab remembers");
  await done();
});

test("S12 another person's own name picked as Alex: no promise to remember it (it stays Jordan's)", async () => {
  const { el, done } = await render({ sentAs: "Jordan Lee", isName: true, sender: { person: "alex" } });
  expect(el.textContent).not.toContain("Tab remembers");
  const named = await render({ sentAs: "Sam P", isName: true, sender: { person: "sam" } });
  expect(named.el.textContent).toContain("Sam P is Sam Park");
  // Only a payback says who sent it, so the promise names that answer, never "Income or a gift" or a transfer.
  expect(named.el.textContent).toContain("Tab remembers this when you save what they paid you back for.");
  await named.done();
  await done();
});

test("S11 someone new by a name the write path refuses says why where it was typed, and isn't picked", async () => {
  const onChange = vi.fn();
  const { el, done } = await render({ sentAs: "Riles", isName: true, sender: null, onChange });
  const search = el.querySelector<HTMLInputElement>('input[aria-label="Find who sent it"]');
  if (!search) throw new Error("no search");
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(search, "R".repeat(41));
    search.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const add = [...el.querySelectorAll("button")].find((b) => b.textContent?.includes("as a new person"));
  await act(async () => add?.dispatchEvent(new MouseEvent("click", { bubbles: true })));
  expect(el.querySelector('[role="alert"]')?.textContent).toBe("Keep the name under 40 characters");
  expect(onChange).not.toHaveBeenCalled();
  const fine = await render({ sentAs: "Riles", isName: true, sender: { name: "Riley Stone" } });
  expect(fine.el.textContent).toContain("Added to People when you save what they paid you back for.");
  await fine.done();
  await done();
});

test("S19 Who is this? with nothing typed lists every one of your people, in the order given (the faces'), above Add as a new person", async () => {
  const { el, done } = await render({ sentAs: "Sam P Park", isName: true, sender: null });
  const list = el.querySelector('ul[aria-label="Your people"]');
  if (!list) throw new Error("no list of your people");
  const rows = [...list.querySelectorAll("button")].map((b) => b.querySelector("span.truncate")?.textContent);
  // Your people first, exactly in the order given; someone new last, by the name as the row reads it.
  expect(rows).toEqual(["Alex Chen", "Sam Park", "Jordan Lee", "Add “Sam P Park” as a new person"]);
  await done();
});
