import { APIError } from "better-auth/api";

/**
 * Who may create an account. Tab is personal: sign-up is open only to the
 * emails in SIGNUP_EMAILS (comma-separated). Empty or unset means closed.
 * Signing in with an existing passkey is never limited by this.
 */
export function allowedSignupEmails(env: string | undefined): Set<string> {
  return new Set(
    (env ?? "")
      .split(",")
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean),
  );
}

export type NewAccount = { name: string; email: string };

/** Reads the sign-up form (sent as the passkey registration's context) and checks it against the allowlist. */
export function parseNewAccount(context: string | null | undefined, allowed: Set<string>): NewAccount {
  let value: unknown;
  try {
    value = JSON.parse(context ?? "");
  } catch {
    throw APIError.from("BAD_REQUEST", { code: "SIGNUP_INVALID", message: "Enter your name and email" });
  }
  const { name, email } = (value ?? {}) as Record<string, unknown>;
  if (typeof name !== "string" || typeof email !== "string" || !name.trim() || !/^[^\s@]+@[^\s@]+$/.test(email.trim())) {
    throw APIError.from("BAD_REQUEST", { code: "SIGNUP_INVALID", message: "Enter your name and email" });
  }
  const account = { name: name.trim().slice(0, 100), email: email.trim().toLowerCase() };
  if (!allowed.has(account.email)) {
    throw APIError.from("FORBIDDEN", { code: "SIGNUP_CLOSED", message: "Sign-up is closed for this email" });
  }
  return account;
}
