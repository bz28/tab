import { createHash, timingSafeEqual } from "node:crypto";
import { APIError } from "better-auth/api";

/**
 * Who may create an account. Tab is personal: sign-up needs the invite code in
 * SIGNUP_CODE (at least 16 characters; unset or shorter means sign-up is
 * closed). An email is never proof of anything here, since Tab sends no mail,
 * so knowing someone's address isn't enough to claim it. Signing in with an
 * existing passkey is never limited by this.
 */
export const MIN_CODE_LENGTH = 16;

export function signupCode(env: string | undefined): string | null {
  const code = env?.trim() ?? "";
  return code.length >= MIN_CODE_LENGTH ? code : null;
}

const digest = (s: string) => createHash("sha256").update(s).digest();

export type NewAccount = { name: string; email: string };

/** Reads the sign-up form (sent as the passkey registration's context) and checks its invite code. */
export function parseNewAccount(context: string | null | undefined, code: string | null): NewAccount {
  if (!code) {
    throw APIError.from("FORBIDDEN", { code: "SIGNUP_CLOSED", message: "Sign-up is closed" });
  }
  let value: unknown;
  try {
    value = JSON.parse(context ?? "");
  } catch {
    value = null;
  }
  const form = (value ?? {}) as Record<string, unknown>;
  // Compare digests so the check takes the same time whatever was typed.
  if (typeof form.code !== "string" || !timingSafeEqual(digest(form.code.trim()), digest(code))) {
    throw APIError.from("FORBIDDEN", { code: "SIGNUP_BAD_CODE", message: "That invite code isn't right" });
  }
  const { name, email } = form;
  if (typeof name !== "string" || typeof email !== "string" || !name.trim() || !/^[^\s@]+@[^\s@]+$/.test(email.trim())) {
    throw APIError.from("BAD_REQUEST", { code: "SIGNUP_INVALID", message: "Enter your name and email" });
  }
  return { name: name.trim().slice(0, 100), email: email.trim().toLowerCase() };
}
