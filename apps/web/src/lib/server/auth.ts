import "server-only";
import { passkey } from "@better-auth/passkey";
import { schema } from "@tab/db";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { ownerDb } from "./db";
import { addDefaultCategories } from "./labels/defaults";
import { signupCode } from "./signup";
import { assertEmailFree, consumeSignupTicket, readSignupTicket, signupPlugin } from "./signup-plugin";
import { trustedOrigins } from "./trusted-origins";

/**
 * Sign-in with passkeys only (Face ID, Touch ID, a security key), through
 * Better Auth. No passwords, no email links. A new account takes the invite
 * code (signup-plugin.ts), then a passkey; the user is created only once the
 * passkey is verified.
 */
function createAuth() {
  const secret = process.env.AUTH_SECRET;
  const baseURL = process.env.AUTH_URL;
  if (!secret || !baseURL) {
    throw new Error("AUTH_SECRET and AUTH_URL must be set (see .env.example)");
  }
  const db = ownerDb();
  const code = signupCode(process.env.SIGNUP_CODE);

  return betterAuth({
    appName: "Tab",
    secret,
    baseURL,
    // Empty unless the app runs behind a proxy that rewrites Origin (docs/deploy.md).
    trustedOrigins: trustedOrigins(process.env.AUTH_TRUSTED_ORIGINS),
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
          // Signed out, a passkey can only be made for a brand-new account,
          // started with the invite code (signup-plugin.ts).
          requireSession: false,
          async resolveUser({ ctx }) {
            const account = await readSignupTicket(ctx);
            await assertEmailFree(ctx, account.email);
            return { id: crypto.randomUUID(), name: account.email, displayName: account.name };
          },
          async afterVerification({ ctx, user }) {
            // A signed-in user adding a passkey: it's theirs, no new account.
            if (ctx.context.session) return;
            // user.name is the email resolveUser gave this passkey.
            const account = await consumeSignupTicket(ctx, user.name);
            const created = await ctx.context.internalAdapter.createUser(
              { id: user.id, name: account.name, email: account.email, emailVerified: false },
              { method: "passkey" },
            );
            // Every new account starts with Tab's categories, the bank's mapped to them (as the sync, in history).
            // If it fails, the account still works: the first bank sync adds them.
            await addDefaultCategories(db, created.id).catch(() => undefined);
            return { userId: created.id };
          },
        },
      }),
      signupPlugin(code),
    ],
  });
}

let auth: ReturnType<typeof createAuth> | undefined;

/** Built on first use, so `next build` doesn't need the secrets. */
export function getAuth() {
  auth ??= createAuth();
  return auth;
}
