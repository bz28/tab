import { describe, expect, test, vi } from "vitest";
import { trustedOrigins } from "./trusted-origins";

describe("AUTH_TRUSTED_ORIGINS", () => {
  test("K4 unset or empty trusts nothing extra", () => {
    expect(trustedOrigins(undefined)).toEqual([]);
    expect(trustedOrigins("")).toEqual([]);
    expect(trustedOrigins(" , ,")).toEqual([]);
  });

  test("K4 a comma-separated list of origins, trimmed, a trailing slash allowed", () => {
    expect(trustedOrigins(" https://preview.example.com , http://localhost:3100/")).toEqual(["https://preview.example.com", "http://localhost:3100"]);
  });

  test("K4 anything that isn't exactly an origin is refused (throws), rather than trusting the wrong thing", () => {
    for (const bad of ["preview.example.com", "https://preview.example.com/accounts", "https://*.example.com", "*", "ftp://example.com", "https://a.example.com?x=1", "javascript:alert(1)"]) {
      expect(() => trustedOrigins(bad), bad).toThrow(/AUTH_TRUSTED_ORIGINS/);
    }
  });
});

describe("Better Auth gets AUTH_TRUSTED_ORIGINS", () => {
  // Better Auth skips its origin check under NODE_ENV=test, so this checks what it's given.
  const trustedBy = async () => {
    vi.resetModules();
    const { getAuth } = await import("./auth");
    return getAuth().options.trustedOrigins;
  };

  test("K4 the listed origins reach Better Auth's trustedOrigins", async () => {
    vi.stubEnv("AUTH_TRUSTED_ORIGINS", "https://preview.example.com,https://other.example.com");
    try {
      expect(await trustedBy()).toEqual(["https://preview.example.com", "https://other.example.com"]);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  test("K4 by default it trusts nothing beyond AUTH_URL", async () => {
    vi.stubEnv("AUTH_TRUSTED_ORIGINS", "");
    try {
      expect(await trustedBy()).toEqual([]);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  test("K4 a bad entry stops Better Auth from being built, so every signed-in page and API call fails", async () => {
    vi.stubEnv("AUTH_TRUSTED_ORIGINS", "https://*.example.com");
    try {
      await expect(trustedBy()).rejects.toThrow(/AUTH_TRUSTED_ORIGINS/);
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
