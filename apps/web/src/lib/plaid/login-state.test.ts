import * as fc from "fast-check";
import { describe, expect, test } from "vitest";

import { errorKind, errorWords, loginState, type StoredLogin, SYNCING_FOR_AT_MOST_MS, TOKEN_UNREADABLE, UNKNOWN, UP_TO_DATE_FOR_MS, worthSyncing } from "./login-state";

const now = new Date("2026-12-30T15:00:00Z");
const ago = (ms: number) => new Date(now.getTime() - ms);
const fine: StoredLogin = { disconnectedAt: null, syncError: null, syncErrorAt: null, syncingSince: null, historyStatus: "complete", lastSyncedAt: ago(60_000) };

describe("L12 every sync error is sorted once", () => {
  test("L12 Plaid's sign-in errors need you: Reconnect", () => {
    for (const code of ["ITEM_LOGIN_REQUIRED", "INVALID_CREDENTIALS", "INVALID_MFA", "ITEM_LOCKED", "USER_SETUP_REQUIRED", "ACCESS_NOT_GRANTED", "ADDITIONAL_CONSENT_REQUIRED", "PASSWORD_RESET_REQUIRED"]) {
      expect(errorKind(code), code).toBe("needsYou");
    }
  });

  test("L12 a token Tab can't read, or a login Plaid no longer has, is permanent", () => {
    for (const code of [TOKEN_UNREADABLE, "ITEM_NOT_FOUND", "INVALID_ACCESS_TOKEN", "ITEM_NOT_SUPPORTED", "INSTITUTION_NO_LONGER_SUPPORTED", "USER_PERMISSION_REVOKED"]) {
      expect(errorKind(code), code).toBe("permanent");
    }
  });

  test("L12 network, timeouts, Plaid's 5xx, rate limits, a bank that's down, a failed save and codes Tab hasn't met are temporary", () => {
    for (const code of ["NETWORK", "TIMEOUT", "INTERNAL_SERVER_ERROR", "HTTP_503", "RATE_LIMIT_EXCEEDED", "INSTITUTION_DOWN", "INSTITUTION_NOT_RESPONDING", "PLANNED_MAINTENANCE", "PRODUCT_NOT_READY", UNKNOWN, "SOMETHING_NEW"]) {
      expect(errorKind(code), code).toBe("temporary");
    }
  });

  test("L12 the words say what happened and what to do, never the code", async () => {
    await fc.assert(
      fc.property(fc.oneof(fc.constantFrom("ITEM_LOGIN_REQUIRED", "ITEM_LOCKED", TOKEN_UNREADABLE, "ITEM_NOT_FOUND", "RATE_LIMIT_EXCEEDED", "TIMEOUT", UNKNOWN), fc.stringMatching(/^[A-Z][A-Z_]{3,30}$/)), (code) => {
        const words = errorWords(code, "Chase");
        expect(words).not.toContain(code);
        expect(words).toMatch(/\.$/);
        // What to do follows from the kind: temporary ones retry on their own, permanent ones disconnect.
        if (errorKind(code) === "temporary") expect(words).toMatch(/tries again on its own/);
        if (errorKind(code) === "permanent") expect(words).toMatch(/Disconnect it/);
      }),
    );
    expect(errorWords(TOKEN_UNREADABLE, "Chase")).toBe("Tab can't read its saved access to this login any more. Disconnect it, then connect the bank again.");
    expect(errorWords("INSTITUTION_DOWN", "Chase")).toBe("Chase isn't answering Plaid right now. Tab tries again on its own.");
  });

  test("L12 the daily sync tries a login only if a sync could help", () => {
    expect(worthSyncing(null)).toBe(true);
    expect(worthSyncing("INTERNAL_SERVER_ERROR")).toBe(true);
    expect(worthSyncing("ITEM_LOGIN_REQUIRED")).toBe(false);
    expect(worthSyncing(TOKEN_UNREADABLE)).toBe(false);
  });
});

describe("L11 a login's state, from what's stored on it", () => {
  test("L11 Up to date only within the last day; after that, the last sync", () => {
    expect(loginState(fine, now)).toEqual({ kind: "ok", upToDate: true });
    expect(loginState({ ...fine, lastSyncedAt: ago(UP_TO_DATE_FOR_MS - 1) }, now)).toEqual({ kind: "ok", upToDate: true });
    expect(loginState({ ...fine, lastSyncedAt: ago(UP_TO_DATE_FOR_MS) }, now)).toEqual({ kind: "ok", upToDate: false });
    expect(loginState({ ...fine, lastSyncedAt: new Date("2026-12-08T12:00:00Z") }, now)).toEqual({ kind: "ok", upToDate: false });
    expect(loginState({ ...fine, lastSyncedAt: null }, now)).toEqual({ kind: "ok", upToDate: false });
  });

  test("L11 checking now while a sync runs; one that started over 5 minutes ago died and is ignored", () => {
    expect(loginState({ ...fine, syncingSince: ago(1000) }, now)).toEqual({ kind: "syncing" });
    expect(loginState({ ...fine, syncingSince: ago(SYNCING_FOR_AT_MOST_MS) }, now)).toEqual({ kind: "ok", upToDate: true });
  });

  test("L11 pulling the history, until Plaid says it's all in; a failure says so instead", () => {
    expect(loginState({ ...fine, historyStatus: "pulling" }, now)).toEqual({ kind: "pulling" });
    expect(loginState({ ...fine, historyStatus: "recent", syncingSince: ago(1000) }, now)).toEqual({ kind: "pulling" });
    expect(loginState({ ...fine, historyStatus: "pulling", syncError: "TIMEOUT", syncErrorAt: ago(5) }, now)).toEqual({ kind: "failed", retrying: true, code: "TIMEOUT", at: ago(5) });
  });

  test("L7 L8 L9 a failure stays, whatever else: sign in again, failed for now (checking again shows), or for good", () => {
    const at = ago(10 * 60_000);
    expect(loginState({ ...fine, syncError: "ITEM_LOGIN_REQUIRED", syncErrorAt: at, syncingSince: ago(1000) }, now)).toEqual({ kind: "signInAgain", code: "ITEM_LOGIN_REQUIRED" });
    expect(loginState({ ...fine, syncError: TOKEN_UNREADABLE, syncErrorAt: at, syncingSince: ago(1000) }, now)).toEqual({ kind: "failed", retrying: false, code: TOKEN_UNREADABLE, at });
    expect(loginState({ ...fine, syncError: "INTERNAL_SERVER_ERROR", syncErrorAt: at }, now)).toEqual({ kind: "failed", retrying: true, code: "INTERNAL_SERVER_ERROR", at });
    // Retrying a temporary failure: "Checking now…" while it runs, and the failure again if it fails.
    expect(loginState({ ...fine, syncError: "INTERNAL_SERVER_ERROR", syncErrorAt: at, syncingSince: ago(1000) }, now)).toEqual({ kind: "syncing" });
  });

  test("L10 disconnected wins over everything", async () => {
    await fc.assert(
      fc.property(fc.option(fc.constantFrom("ITEM_LOGIN_REQUIRED", TOKEN_UNREADABLE, "TIMEOUT")), fc.constantFrom("pulling", "recent", "complete"), fc.boolean(), (syncError, historyStatus, syncing) => {
        const login: StoredLogin = { disconnectedAt: ago(1), syncError, syncErrorAt: syncError ? ago(2) : null, syncingSince: syncing ? ago(3) : null, historyStatus, lastSyncedAt: ago(4) };
        expect(loginState(login, now)).toEqual({ kind: "disconnected" });
      }),
    );
  });
});
