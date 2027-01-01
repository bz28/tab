// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, test } from "vitest";

import type { Owing } from "@/lib/tab/home";

import { VenmoNudge } from "./venmo-nudge";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const owing = (person: string, name: string, venmoHandle: string | null): Owing => ({ person, name, owes: 2000, what: "Los Tacos No. 1", venmoHandle });

async function render(list: Owing[]) {
  const el = document.createElement("div");
  const root = createRoot(el);
  await act(async () => root.render(<VenmoNudge owing={list} />));
  return el.querySelector("a");
}

test("N15 Home's Owed to you: one quiet line for everyone without a Venmo username, opening the first of them (in the list's order) with the field open", async () => {
  const two = await render([owing("a", "Alex Chen", "alex-chen-example"), owing("s", "Sam Park", null), owing("j", "Jordan Lee", null)]);
  expect(two?.textContent).toBe("Add Venmo usernames to send reminders");
  expect(two?.getAttribute("href")).toBe("/people/s?venmo=1");
  const one = await render([owing("a", "Alex Chen", "alex-chen-example"), owing("j", "Jordan Lee", null)]);
  expect(one?.textContent).toBe("Add Jordan's Venmo username to send a reminder");
  expect(one?.getAttribute("href")).toBe("/people/j?venmo=1");
  // A username Remind can't use (too short) is no username: the same test Remind uses.
  expect((await render([owing("a", "Alex Chen", "al")]))?.textContent).toBe("Add Alex's Venmo username to send a reminder");
  // Everyone can get a Remind: no line.
  expect(await render([owing("a", "Alex Chen", "alex-chen-example")])).toBeNull();
});
