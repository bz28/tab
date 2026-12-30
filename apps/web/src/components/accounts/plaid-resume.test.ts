import { describe, expect, test } from "vitest";
import { oauthResume } from "./plaid-resume";

const BACK = "https://tab.example.com/accounts?oauth_state_id=fake-state-0000";
const saved = (v: unknown) => JSON.stringify(v);

describe("coming back from an OAuth bank", () => {
  test("K3 a plain visit to Accounts resumes nothing", () => {
    expect(oauthResume("https://tab.example.com/accounts", saved({ token: "link-sandbox-fake" }))).toEqual({ kind: "none" });
    expect(oauthResume("https://tab.example.com/accounts?oauth_state_id=", null)).toEqual({ kind: "none" });
  });

  test("K3 back from the bank, Plaid's window reopens with the same token and the address you came back to", () => {
    expect(oauthResume(BACK, saved({ token: "link-sandbox-fake" }))).toEqual({ kind: "resume", token: "link-sandbox-fake", receivedRedirectUri: BACK });
  });

  test("K3 signing in again to a bank you have resumes for that bank", () => {
    expect(oauthResume(BACK, saved({ token: "link-sandbox-update-fake", itemId: "00000000-0000-4000-8000-000000000001" }))).toEqual({
      kind: "resume",
      token: "link-sandbox-update-fake",
      itemId: "00000000-0000-4000-8000-000000000001",
      receivedRedirectUri: BACK,
    });
  });

  test("K3 back from the bank with nothing saved (another browser, or the window already closed) is lost, not guessed", () => {
    for (const s of [null, "", "not json", saved(null), saved({}), saved({ token: "" }), saved({ token: 5 }), saved([])]) {
      expect(oauthResume(BACK, s), String(s)).toEqual({ kind: "lost" });
    }
  });
});
