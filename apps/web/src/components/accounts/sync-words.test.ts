import { describe, expect, test } from "vitest";

import type { LoginStatus } from "./account";
import { syncNotice, type SyncResult } from "./sync-words";

const upToDate: LoginStatus = { kind: "ok", upToDate: true };
const r = (bank: string, status: SyncResult["status"], extra: Partial<SyncResult> = {}): SyncResult => ({ name: bank, added: 0, status, ...extra });

describe("L14 Sync now's words come from each login's state after it, as its row shows it", () => {
  test("L14 every login up to date: nothing new, or how many came in", () => {
    expect(syncNotice([r("Chase", upToDate), r("Amex", upToDate)])).toBe("Up to date: nothing new yet.");
    expect(syncNotice([r("Chase", upToDate, { added: 3 }), r("Amex", upToDate)])).toBe("3 new payments.");
    expect(syncNotice([r("Chase", upToDate, { added: 1 })])).toBe("1 new payment.");
    // T9: a big first sync has its commas.
    expect(syncNotice([r("Chase", upToDate, { added: 2491 })])).toBe("2,491 new payments.");
  });

  test("L14 a login still pulling its history never reads as up to date", () => {
    expect(syncNotice([r("Chase", { kind: "pulling" })])).toBe("Still pulling Chase's history.");
    expect(syncNotice([r("Chase", { kind: "pulling" }, { added: 40 })])).toBe("40 new payments. Still pulling Chase's history.");
    expect(syncNotice([r("Amex", upToDate), r("Chase", { kind: "pulling" })])).toBe("Amex is up to date. Still pulling Chase's history.");
    expect(syncNotice([r("Amex", upToDate), r("BofA", upToDate), r("Chase", { kind: "pulling" })])).toBe("Amex and BofA are up to date. Still pulling Chase's history.");
  });

  test("L14 a login that didn't sync says why once, by its bank's name", () => {
    expect(syncNotice([r("Chase", { kind: "failed", retrying: true, why: "", tried: "" }), r("Amex", upToDate)])).toBe("Amex is up to date. Chase didn't sync. Tab tries again on its own.");
    expect(syncNotice([r("Chase", { kind: "failed", retrying: false, why: "", tried: "" })])).toBe("Chase can't sync any more: see below.");
    expect(syncNotice([r("Venmo", { kind: "signInAgain", why: "" })])).toBe("Venmo needs you to sign in again.");
    expect(syncNotice([r("Chase", { kind: "syncing" })])).toBe("Still checking Chase.");
    // No answer at all (offline) is a try that can be made again; a login disconnected meanwhile says so.
    expect(syncNotice([r("Chase", null)])).toBe("Chase didn't sync. Tab tries again on its own.");
    expect(syncNotice([r("Chase", undefined)])).toBe("Chase is no longer connected.");
  });

  test("L14 asked again within the minute: it waits, whatever the login's state, and says for how long", () => {
    expect(syncNotice([r("Chase", upToDate, { wait: 42 })])).toBe("Chase was just checked: try again in 42 seconds.");
    expect(syncNotice([r("Chase", upToDate, { wait: 1 }), r("Amex", upToDate)])).toBe("Amex is up to date. Chase was just checked: try again in 1 second.");
  });

  test("L14 two logins at the same bank are told apart by their names", () => {
    expect(syncNotice([r("Chase", upToDate), r("Chase 2", { kind: "failed", retrying: true, why: "", tried: "" })])).toBe(
      "Chase is up to date. Chase 2 didn't sync. Tab tries again on its own.",
    );
  });
});
