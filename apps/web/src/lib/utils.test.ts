import { expect, test } from "vitest";
import { cn } from "./utils";

test("cn lets the later Tailwind class win", () => {
  expect(cn("px-2 text-sm", false, "px-4")).toBe("text-sm px-4");
});

test("Tab's type sizes and text colors don't replace each other", () => {
  expect(cn("text-body text-primary-foreground", "text-title")).toBe("text-primary-foreground text-title");
  expect(cn("text-caption", "text-body")).toBe("text-body");
});
