import "server-only";
import { passkey } from "@better-auth/passkey";
import { schema } from "@tab/db";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError } from "better-auth/api";
import { ownerDb } from "./db";
import { allowedSignupEmails, parseNewAccount } from "./signup";

/**
 * Sign-in with passkeys only (Face ID, Touch ID, a security key), through
 * Better Auth. No passwords, no email links. New accounts are made in one
 * step: the sign-up form's name and email travel with the passkey ceremony,
 * and the user is created only once the passkey is verified.
 */
function createAuth() {
  const secret = process.env.AUTH_SECRET;
  const baseURL = process.env.AUTH_URL;
  if (!secret || !baseURL) {
    throw new Error("AUTH_SECRET and AUTH_URL must be set (see .env.example)");
  }
  const db = ownerDb();
  const signupEmails = allowedSignupEmails(process.env.SIGNUP_EMAILS);

  return betterAuth({
    appName: "Tab",
    secret,
    baseURL,
    database: drizzleAdapter(db, {
      provider: "pg",
      schema: {
        user: schema.users,
        session: schema.sessions,
        account: schema.authAccounts,
        verification: schema.verifications,
        passkey: schema.passkeys,
      },
    }),
    advanced: { database: { generateId: "uuid" } },
    // Passkeys are the only way in.
    emailAndPassword: { enabled: false },
    plugins: [
      passkey({
        rpName: "Tab",
        authenticatorSelection: { residentKey: "required", userVerification: "required" },
        registration: {
          // Signed out, a passkey can only be made for a brand-new account.
          requireSession: false,
          async resolveUser({ ctx, context }) {
            const account = parseNewAccount(context, signupEmails);
            if (await ctx.context.internalAdapter.findUserByEmail(account.email)) {
              throw APIError.from("BAD_REQUEST", { code: "SIGNUP_TAKEN", message: "That email already has an account. Sign in with your passkey" });
            }
            return { id: crypto.randomUUID(), name: account.email, displayName: account.name };
          },
          async afterVerification({ ctx, user, context }) {
            // A signed-in user adding a passkey: it's theirs, no new account.
            if (ctx.context.session) return;
            const account = parseNewAccount(context, signupEmails);
            const created = await ctx.context.internalAdapter.createUser(
              { id: user.id, name: account.name, email: account.email, emailVerified: false },
              { method: "passkey" },
            );
            return { userId: created.id };
          },
        },
      }),
    ],
  });
}

let auth: ReturnType<typeof createAuth> | undefined;

/** Built on first use, so `next build` doesn't need the secrets. */
export function getAuth() {
  auth ??= createAuth();
  return auth;
}
