import { describe, expect, test } from "vitest";
import { parseNewAccount, signupCode } from "./signup";

const CODE = "fake-invite-code-0123456789"; // a fake test code
const form = (v: Record<string, unknown>) => ({ name: "Demo", email: "demo@example.com", code: CODE, ...v });

describe("sign-up", () => {
  test("the right invite code creates an account", () => {
    expect(parseNewAccount(form({ name: " Demo ", email: " DEMO@example.com" }), CODE)).toEqual({ name: "Demo", email: "demo@example.com" });
  });

  test("knowing someone's email isn't enough: a missing or wrong code is refused", () => {
    expect(() => parseNewAccount(form({ code: undefined }), CODE)).toThrow(/invite code/);
    expect(() => parseNewAccount(form({ code: "fake-invite-code-0123456780" }), CODE)).toThrow(/invite code/);
    expect(() => parseNewAccount(form({ code: 123 }), CODE)).toThrow(/invite code/);
    expect(() => parseNewAccount("not an object", CODE)).toThrow(/invite code/);
    expect(() => parseNewAccount(null, CODE)).toThrow(/invite code/);
  });

  test("no code set, or a short one, closes sign-up", () => {
    expect(signupCode(undefined)).toBeNull();
    expect(signupCode("short-code")).toBeNull();
    expect(signupCode(` ${CODE} `)).toBe(CODE);
    expect(() => parseNewAccount(form({}), signupCode(""))).toThrow(/closed/);
  });

  test("with the right code, a missing name or bad email is refused", () => {
    for (const bad of [{ name: undefined }, { name: " " }, { email: "nope" }, { email: 5 }]) {
      expect(() => parseNewAccount(form(bad), CODE)).toThrow(/name and email/);
    }
  });
});
