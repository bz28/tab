// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, test, vi } from "vitest";

/**
 * A sheet's save when the session has ended: the action refuses before it
 * runs ("Sign in first"), and the sheet says to sign in again rather than
 * "Try again", which could never work.
 */
// Every action is a stub (a list would miss the next one added); signed out, link refuses before it runs.
vi.mock("@/lib/server/labels/actions", () => {
  const refused = vi.fn(() => Promise.reject(new Error("Sign in first")));
  const stubs = new Map<string | symbol, unknown>();
  return new Proxy({}, {
    get: (_, name) => (name === "link" ? refused : name === "then" ? undefined : stubs.get(name) ?? stubs.set(name, vi.fn()).get(name)),
    has: () => true,
  });
});
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const { SaveNotice, useSave } = await import("./use-change");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function Sheet() {
  const { notice, save, undo } = useSave();
  return (
    <>
      <button type="button" onClick={() => void save({ kind: "link", paymentRowId: "p", picks: [{ share: { rowId: "r", person: "a" } }] }, "Linked")}>
        Save
      </button>
      <SaveNotice notice={notice} onUndo={(id) => void undo(id)} />
    </>
  );
}

test("signed out, a sheet's save says to sign in again", async () => {
  // The session check finds nobody signed in.
  vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(new Response("null", { status: 200, headers: { "content-type": "application/json" } }))));
  const el = document.createElement("div");
  const root = createRoot(el);
  await act(async () => root.render(<Sheet />));
  await act(async () => el.querySelector("button")?.dispatchEvent(new MouseEvent("click", { bubbles: true })));
  await act(async () => new Promise((r) => setTimeout(r, 0)));
  expect(el.textContent).toContain("Sign in again to save that");
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
});
