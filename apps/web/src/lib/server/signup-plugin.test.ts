import { describe, expect, test } from "vitest";
import { consumeSignupTicket } from "./signup-plugin";

/** A stand-in for Better Auth's context: the cookie holds `ticket`, whose row is `account`. */
function fakeCtx(account: { name: string; email: string } | null) {
  return {
    getSignedCookie: async () => "ticket-b",
    context: {
      secret: "fake",
      createAuthCookie: (name: string) => ({ name, attributes: {} }),
      internalAdapter: {
        consumeVerificationValue: async () =>
          account && { value: JSON.stringify(account), expiresAt: new Date(Date.now() + 60_000) },
      },
    },
  } as unknown as Parameters<typeof consumeSignupTicket>[0];
}

describe("sign-up ticket", () => {
  test("the account matches the passkey's email", async () => {
    await expect(consumeSignupTicket(fakeCtx({ name: "Demo", email: "a@example.com" }), "a@example.com")).resolves.toEqual({ name: "Demo", email: "a@example.com" });
  });

  test("a ticket swapped mid-ceremony (sign-up restarted in another tab) is refused", async () => {
    await expect(consumeSignupTicket(fakeCtx({ name: "Other", email: "b@example.com" }), "a@example.com")).rejects.toThrow(/Start again/);
  });

  test("a used-up or missing ticket is refused", async () => {
    await expect(consumeSignupTicket(fakeCtx(null), "a@example.com")).rejects.toThrow(/Start again/);
  });
});
