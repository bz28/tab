import { expect, test } from "vitest";
import { cn } from "./utils";

test("cn lets the later Tailwind class win", () => {
  expect(cn("px-2 text-sm", false, "px-4")).toBe("text-sm px-4");
});

test("Tab's type sizes and text colors don't replace each other", () => {
  expect(cn("text-body text-primary-foreground", "text-title")).toBe("text-primary-foreground text-title");
  expect(cn("text-caption", "text-body")).toBe("text-body");
});

test("J8 a font size never drops the line height beside it (HeroMoney's sizes keep its leading)", () => {
  expect(cn("hero leading-[1.15]", "text-[3.5rem]")).toBe("hero leading-[1.15] text-[3.5rem]");
  expect(cn("leading-tight", "text-title")).toBe("leading-tight text-title");
  expect(cn("leading-tight", "leading-none")).toBe("leading-none");
});
