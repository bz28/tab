import { describe, expect, test } from "vitest";
import { allowedSignupEmails, parseNewAccount } from "./signup";

const allowed = allowedSignupEmails(" Demo@Example.com, second@example.com ,");
const ctx = (v: unknown) => JSON.stringify(v);

describe("sign-up", () => {
  test("only allowlisted emails can create an account, case-insensitively", () => {
    expect(parseNewAccount(ctx({ name: " Demo ", email: "DEMO@example.com" }), allowed)).toEqual({ name: "Demo", email: "demo@example.com" });
    expect(() => parseNewAccount(ctx({ name: "Alex", email: "alex@example.com" }), allowed)).toThrow(/closed/);
  });

  test("an empty or missing allowlist closes sign-up", () => {
    expect(allowedSignupEmails(undefined).size).toBe(0);
    expect(() => parseNewAccount(ctx({ name: "Demo", email: "demo@example.com" }), allowedSignupEmails(""))).toThrow(/closed/);
  });

  test("a missing name, bad email or garbage context is refused", () => {
    for (const bad of [null, "", "not json", ctx({ email: "demo@example.com" }), ctx({ name: "Demo", email: "nope" }), ctx({ name: " ", email: "demo@example.com" }), ctx([1])]) {
      expect(() => parseNewAccount(bad, allowed)).toThrow(/name and email/);
    }
  });
});
