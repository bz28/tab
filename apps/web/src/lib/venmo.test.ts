import { describe, expect, test } from "vitest";

import { venmoRequestUrl } from "./venmo";

describe("Request $X on Venmo", () => {
  test("fills in who, how much (to the cent) and the note", () => {
    const url = new URL(venmoRequestUrl("@alex-example", 1005, "Tab: what's left")!);
    expect(url.origin).toBe("https://venmo.com");
    expect(url.searchParams.get("txn")).toBe("charge");
    expect(url.searchParams.get("recipients")).toBe("alex-example");
    expect(url.searchParams.get("amount")).toBe("10.05");
    expect(url.searchParams.get("note")).toBe("Tab: what's left");
  });

  test("no link without a username, for nothing owed, or for a username that isn't one", () => {
    expect(venmoRequestUrl(null, 1000, "x")).toBeNull();
    expect(venmoRequestUrl("", 1000, "x")).toBeNull();
    expect(venmoRequestUrl("alex-example", 0, "x")).toBeNull();
    expect(venmoRequestUrl("alex-example", -500, "x")).toBeNull();
    expect(venmoRequestUrl("alex&amount=1", 1000, "x")).toBeNull();
  });
});
