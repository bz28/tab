// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, test, vi } from "vitest";

/**
 * O7 A save's notice lives as DESIGN.md says, one definition for every screen that saves through `useSave` (a person's
 * page, the sheets): what it did, with Undo, for 5 seconds; each save is the next change, so a refusal shown elsewhere
 * (in a sheet) never brings back the notice of the change before it.
 */
vi.mock("@/lib/server/labels/actions", () => {
  const stubs = new Map<string | symbol, unknown>([
    ["unlink", vi.fn(() => Promise.resolve({ ok: true, entry: { id: "e1", patches: [] }, loose: [] }))],
    ["renamePerson", vi.fn(() => Promise.resolve({ ok: false, error: "Pick another name" }))],
  ]);
  return new Proxy({}, {
    get: (_, name) => (name === "then" ? undefined : stubs.get(name) ?? stubs.set(name, vi.fn()).get(name)),
    has: () => true,
  });
});
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const { SaveNotice, useSave } = await import("./use-change");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function Page() {
  const { notice, save, undo } = useSave();
  return (
    <>
      <button type="button" id="unlink" onClick={() => void save({ kind: "unlink", paymentRowId: "p", share: { rowId: "r", person: "sam" } }, "Unlinked Sam")}>
        Unlink
      </button>
      <button type="button" id="rename" onClick={() => void save({ kind: "renamePerson", id: "sam", name: "" }, "Renamed", { errorHere: true })}>
        Rename
      </button>
      <SaveNotice notice={notice} onUndo={(id) => void undo(id)} />
    </>
  );
}

test("O7 a save's notice goes after 5 seconds, and a refusal shown in its sheet never brings the one before it back", async () => {
  vi.useFakeTimers();
  const el = document.createElement("div");
  const root = createRoot(el);
  const click = (id: string) => act(async () => el.querySelector(`#${id}`)?.dispatchEvent(new MouseEvent("click", { bubbles: true })));
  await act(async () => root.render(<Page />));
  await click("unlink");
  expect(el.textContent).toContain("Unlinked Sam");
  // A refused save said in its sheet: the notice before it is gone, not shown again.
  await click("rename");
  expect(el.textContent).not.toContain("Unlinked Sam");
  expect(el.textContent).not.toContain("Pick another name");
  // A new one lasts 5 seconds.
  await click("unlink");
  expect(el.textContent).toContain("Unlinked Sam");
  await act(async () => vi.advanceTimersByTime(4900));
  expect(el.textContent).toContain("Unlinked Sam");
  await act(async () => vi.advanceTimersByTime(200));
  expect(el.textContent).not.toContain("Unlinked Sam");
  await act(async () => root.unmount());
  vi.useRealTimers();
});
