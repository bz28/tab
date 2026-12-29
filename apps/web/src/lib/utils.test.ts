import { expect, test } from "vitest";
import { cn } from "./utils";

test("cn lets the later Tailwind class win", () => {
  expect(cn("px-2 text-sm", false, "px-4")).toBe("text-sm px-4");
});
