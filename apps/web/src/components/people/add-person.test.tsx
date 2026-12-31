// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, test, vi } from "vitest";

/**
 * S7 People's + Add person: a name the write path refuses says why once, in the sheet where you typed it, never
 * again in the page's notice behind it (the same root as the Split sheet's Add: `useSave`'s errorHere).
 */
const refused = { ok: false, error: "You already have Alex Chen" } as const;
vi.mock("@/lib/server/labels/actions", () => {
  const stubs = new Map<string | symbol, unknown>([["createPerson", vi.fn(() => Promise.resolve(refused))]]);
  return new Proxy({}, {
    get: (_, name) => (name === "then" ? undefined : stubs.get(name) ?? stubs.set(name, vi.fn()).get(name)),
    has: () => true,
  });
});
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));

const { AddPerson } = await import("./add-person");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

test("S7 a refused Add person says why once, in its sheet", async () => {
  const el = document.createElement("div");
  document.body.append(el);
  const root = createRoot(el);
  await act(async () => root.render(<AddPerson beforeTab="2026-11-30" />));
  const open = [...document.querySelectorAll("button")].find((b) => b.textContent?.includes("Add person"));
  await act(async () => open?.dispatchEvent(new MouseEvent("click", { bubbles: true })));
  const input = document.querySelector<HTMLInputElement>('input[aria-label="Name"]');
  if (!input) throw new Error("no name field");
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, "alex chen");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => input.form?.requestSubmit());
  await act(async () => new Promise((r) => setTimeout(r, 0)));
  expect(document.body.textContent?.split(refused.error).length).toBe(2);
  await act(async () => root.unmount());
  el.remove();
});
