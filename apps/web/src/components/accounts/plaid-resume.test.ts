import { describe, expect, test } from "vitest";
import { oauthResume, SAVED_KEY } from "./plaid-resume";

const BACK = "https://tab.example.com/accounts?oauth_state_id=fake-state-0000";
const VENMO = "00000000-0000-4000-8000-000000000002";
const LOGINS = ["00000000-0000-4000-8000-000000000001", VENMO];
const saved = (v: unknown) => JSON.stringify(v);

describe("coming back from an OAuth bank", () => {
  test("K3 a plain visit to Accounts resumes nothing", () => {
    expect(oauthResume("https://tab.example.com/accounts", saved({ token: "link-sandbox-fake" }), LOGINS)).toEqual({ kind: "none" });
    expect(oauthResume("https://tab.example.com/accounts?oauth_state_id=", null, LOGINS)).toEqual({ kind: "none" });
  });

  test("K3 back from the bank, Plaid's window reopens with the same token and the address you came back to", () => {
    expect(oauthResume(BACK, saved({ token: "link-sandbox-fake" }), LOGINS)).toEqual({ kind: "resume", token: "link-sandbox-fake", receivedRedirectUri: BACK });
  });

  test("K3 signing in again resumes for the very login you tapped Reconnect on", () => {
    expect(oauthResume(BACK, saved({ token: "link-sandbox-update-fake", itemId: VENMO }), LOGINS)).toEqual({
      kind: "resume",
      token: "link-sandbox-update-fake",
      itemId: VENMO,
      receivedRedirectUri: BACK,
    });
  });

  test("K3 a reconnect whose login is gone is lost, never finished as a new bank", () => {
    expect(oauthResume(BACK, saved({ token: "link-sandbox-update-fake", itemId: VENMO }), LOGINS.slice(0, 1))).toEqual({ kind: "lost" });
    expect(oauthResume(BACK, saved({ token: "link-sandbox-update-fake", itemId: 7 }), LOGINS)).toEqual({ kind: "lost" });
  });

  test("K3 back from the bank with nothing saved (another browser, or the window already closed) is lost, not guessed", () => {
    for (const s of [null, "", "not json", saved(null), saved({}), saved({ token: "" }), saved({ token: 5 }), saved([])]) {
      expect(oauthResume(BACK, s, LOGINS), String(s)).toEqual({ kind: "lost" });
    }
  });

  test("K3 a reconnect saved before windows named their login (under the old key, with an account) is never read, so it's lost, not a new bank", () => {
    // The old key isn't this one: what it holds is never read. Read under it anyway, the old shape would resume as a new bank.
    expect(SAVED_KEY).not.toBe("tab.plaid-window");
    expect(oauthResume(BACK, null, LOGINS)).toEqual({ kind: "lost" });
  });
});
