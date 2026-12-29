import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";

import { Avatar, colorOf, initialOf, MerchantTile } from "./avatar";

test("a name keeps its color, and the palette is used (not one color for everyone)", () => {
  expect(colorOf("Alex Chen")).toBe(colorOf("Alex Chen"));
  const names = ["Alex Chen", "Sam Park", "Jordan Lee", "Bar Goto", "Death & Co", "Whole Foods", "Lilia", "Uber", "Ticketmaster", "Instant transfer fee"];
  expect(new Set(names.map(colorOf)).size).toBeGreaterThanOrEqual(5);
});

test("the initial is the first letter or digit", () => {
  expect(initialOf("alex chen")).toBe("A");
  expect(initialOf("7-Eleven")).toBe("7");
  expect(initialOf("@@")).toBe("?");
});

test("a merchant shows the bank's logo when there is one, else its initial", () => {
  expect(renderToStaticMarkup(<MerchantTile name="Uber" logoUrl="https://plaid-merchant-logos.plaid.com/uber.png" />)).toContain('src="https://plaid-merchant-logos.plaid.com/uber.png"');
  expect(renderToStaticMarkup(<MerchantTile name="Uber" />)).toContain(">U<");
  expect(renderToStaticMarkup(<Avatar name="You" me />)).toContain("bg-primary");
});
