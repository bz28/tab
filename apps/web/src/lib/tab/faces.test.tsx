// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, test } from "vitest";

import { useSittingOrder } from "./faces";
import { SESSION_KEY } from "./review-session";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// Fake people only.
const people = [
  { id: "alex", name: "Alex Chen" },
  { id: "sam", name: "Sam Park" },
  { id: "jordan", name: "Jordan Lee" },
];

function Names({ list }: { list: typeof people }) {
  return <p>{useSittingOrder(list).map((p) => p.name).join(", ")}</p>;
}

test("W14 a list a sheet read in split order (the Split sheet's, the Link sheet's Who is this?) is put in the faces' order To review's sitting froze", async () => {
  window.sessionStorage.setItem(SESSION_KEY, JSON.stringify({ skipped: [], faces: ["sam", "alex"] }));
  const el = document.createElement("div");
  const root = createRoot(el);
  await act(async () => root.render(<Names list={people} />));
  // Sam and Alex as the sitting froze them; Jordan, whom it didn't know, after.
  expect(el.textContent).toBe("Sam Park, Alex Chen, Jordan Lee");
  await act(async () => root.unmount());
  window.sessionStorage.removeItem(SESSION_KEY);
});
