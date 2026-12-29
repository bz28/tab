import { describe, expect, test } from "vitest";
import { decryptToken, encryptToken } from "./crypto";

// Fake keys and a fake token: never a real Plaid value.
const KEY = Buffer.alloc(32, 1).toString("base64");
const OTHER = Buffer.alloc(32, 2).toString("base64");
const TOKEN = "access-sandbox-00000000-fake";

describe("Plaid token encryption", () => {
  test("round-trips, and never stores the token in the clear", () => {
    const stored = encryptToken(TOKEN, KEY);
    expect(stored).not.toContain(TOKEN);
    expect(stored.startsWith("v1.")).toBe(true);
    expect(decryptToken(stored, KEY)).toBe(TOKEN);
  });

  test("each encryption is different (fresh IV)", () => {
    expect(encryptToken(TOKEN, KEY)).not.toBe(encryptToken(TOKEN, KEY));
  });

  test("a wrong key fails instead of returning garbage", () => {
    expect(() => decryptToken(encryptToken(TOKEN, KEY), OTHER)).toThrow(/wrong key or tampered/);
  });

  test("a changed or truncated value fails", () => {
    const [v = "", iv = "", tag = "", ct = ""] = encryptToken(TOKEN, KEY).split(".");
    const flipped = Buffer.from(ct, "base64url");
    flipped.writeUInt8(flipped.readUInt8(0) ^ 1, 0);
    expect(() => decryptToken([v, iv, tag, flipped.toString("base64url")].join("."), KEY)).toThrow(/wrong key or tampered/);
    // A shortened auth tag is refused (GCM would otherwise accept short tags).
    const shortTag = Buffer.from(tag, "base64url").subarray(0, 4).toString("base64url");
    expect(() => decryptToken([v, iv, shortTag, ct].join("."), KEY)).toThrow();
    expect(() => decryptToken("not-a-token", KEY)).toThrow(/not an encrypted token/);
  });

  test("a key that isn't 32 bytes is refused", () => {
    expect(() => encryptToken(TOKEN, Buffer.alloc(16).toString("base64"))).toThrow(/32 bytes/);
  });

  test("the error never includes the key or the token", () => {
    try {
      decryptToken(encryptToken(TOKEN, KEY), OTHER);
    } catch (e) {
      expect(String(e)).not.toContain(TOKEN);
      expect(String(e)).not.toContain(KEY);
    }
  });
});
