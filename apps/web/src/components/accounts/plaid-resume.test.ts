import { describe, expect, test } from "vitest";
import { oauthResume } from "./plaid-resume";

const BACK = "https://tab.example.com/accounts?oauth_state_id=fake-state-0000";
const SAPPHIRE = "00000000-0000-4000-8000-000000000002";
const ACCOUNTS = ["00000000-0000-4000-8000-000000000001", SAPPHIRE];
const saved = (v: unknown) => JSON.stringify(v);

describe("coming back from an OAuth bank", () => {
  test("K3 a plain visit to Accounts resumes nothing", () => {
    expect(oauthResume("https://tab.example.com/accounts", saved({ token: "link-sandbox-fake" }), ACCOUNTS)).toEqual({ kind: "none" });
    expect(oauthResume("https://tab.example.com/accounts?oauth_state_id=", null, ACCOUNTS)).toEqual({ kind: "none" });
  });

  test("K3 back from the bank, Plaid's window reopens with the same token and the address you came back to", () => {
    expect(oauthResume(BACK, saved({ token: "link-sandbox-fake" }), ACCOUNTS)).toEqual({ kind: "resume", token: "link-sandbox-fake", receivedRedirectUri: BACK });
  });

  test("K3 signing in again resumes for the very account you tapped Reconnect on, not another on the same login", () => {
    expect(oauthResume(BACK, saved({ token: "link-sandbox-update-fake", accountId: SAPPHIRE }), ACCOUNTS)).toEqual({
      kind: "resume",
      token: "link-sandbox-update-fake",
      accountId: SAPPHIRE,
      receivedRedirectUri: BACK,
    });
  });

  test("K3 a reconnect whose account is gone is lost, never finished as a new bank", () => {
    expect(oauthResume(BACK, saved({ token: "link-sandbox-update-fake", accountId: SAPPHIRE }), ACCOUNTS.slice(0, 1))).toEqual({ kind: "lost" });
    expect(oauthResume(BACK, saved({ token: "link-sandbox-update-fake", accountId: 7 }), ACCOUNTS)).toEqual({ kind: "lost" });
  });

  test("K3 back from the bank with nothing saved (another browser, or the window already closed) is lost, not guessed", () => {
    for (const s of [null, "", "not json", saved(null), saved({}), saved({ token: "" }), saved({ token: 5 }), saved([])]) {
      expect(oauthResume(BACK, s, ACCOUNTS), String(s)).toEqual({ kind: "lost" });
    }
  });
});
