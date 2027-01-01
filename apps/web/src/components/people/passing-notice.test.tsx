// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, test, vi } from "vitest";

import type { Notice } from "@/components/sheets/use-change";

import { usePassingNotice } from "./passing-notice";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function Page({ n, busy }: { n: Notice | null; busy: boolean }) {
  const shown = usePassingNotice(n, busy);
  return <p>{shown?.text ?? ""}</p>;
}

test("O7 a person's page notice goes after 5 seconds, and a save that starts after it (even one refused in its sheet) never brings it back", async () => {
  vi.useFakeTimers();
  const el = document.createElement("div");
  const root = createRoot(el);
  const drive = (n: Notice | null, busy: boolean) => root.render(<Page n={n} busy={busy} />);
  await act(async () => drive(null, false));
  const renamed: Notice = { text: "Renamed Alex", undo: "e1" };
  await act(async () => drive(renamed, false));
  expect(el.textContent).toBe("Renamed Alex");
  // A save starts (useSave hides its notice while busy), then is refused in its sheet: the same notice comes back from useSave.
  await act(async () => drive(null, true));
  await act(async () => drive(renamed, false));
  expect(el.textContent).toBe("");
  // A new one shows for 5 seconds.
  const unlinked: Notice = { text: "Unlinked Sam", undo: "e2" };
  await act(async () => drive(unlinked, false));
  await act(async () => vi.advanceTimersByTime(4900));
  expect(el.textContent).toBe("Unlinked Sam");
  await act(async () => vi.advanceTimersByTime(200));
  expect(el.textContent).toBe("");
  // A refusal stays.
  await act(async () => drive({ text: "Pick another name", error: true }, false));
  await act(async () => vi.advanceTimersByTime(10_000));
  expect(el.textContent).toBe("Pick another name");
  await act(async () => root.unmount());
  vi.useRealTimers();
});
