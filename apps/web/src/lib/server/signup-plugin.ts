import "server-only";
import type { BetterAuthPlugin } from "better-auth";
import { APIError, createAuthEndpoint } from "better-auth/api";
import type { setCookieCache } from "better-auth/cookies";
import { type NewAccount, parseNewAccount } from "./signup";

/**
 * Sign-up, step 1: POST /api/auth/sign-up/start with { name, email, code }.
 * The invite code is checked here, in a POST body, and never stored or put in
 * a URL. What's kept is a single-use ticket: { name, email } in a verification
 * row for 10 minutes, its id in a signed httpOnly cookie. Step 2 is the passkey
 * ceremony, whose hooks (auth.ts) read the ticket from the cookie and use it once.
 */

const TICKET_COOKIE = "signup_ticket";
const TICKET_MINUTES = 10;
const ticketKey = (ticket: string) => `signup:${ticket}`;

/** Better Auth's endpoint context (its type isn't exported by name). */
type Ctx = Parameters<typeof setCookieCache>[0];

const noTicket = () => APIError.from("FORBIDDEN", { code: "SIGNUP_NOT_STARTED", message: "Start again: enter your name, email and invite code" });

export async function assertEmailFree(ctx: Ctx, email: string) {
  if (await ctx.context.internalAdapter.findUserByEmail(email)) {
    throw APIError.from("BAD_REQUEST", { code: "SIGNUP_TAKEN", message: "That email already has an account. Sign in with your passkey" });
  }
}

async function ticketFrom(ctx: Ctx): Promise<string> {
  const cookie = ctx.context.createAuthCookie(TICKET_COOKIE);
  const ticket = await ctx.getSignedCookie(cookie.name, ctx.context.secret);
  if (!ticket) throw noTicket();
  return ticket;
}

const live = (row: { value: string; expiresAt: Date } | null): NewAccount => {
  if (!row || new Date(row.expiresAt).getTime() <= Date.now()) throw noTicket();
  return JSON.parse(row.value) as NewAccount;
};

/** The account the started sign-up is for (doesn't use the ticket up). */
export async function readSignupTicket(ctx: Ctx): Promise<NewAccount> {
  return live(await ctx.context.internalAdapter.findVerificationValue(ticketKey(await ticketFrom(ctx))));
}

/**
 * The account to create for a just-verified passkey, using the ticket up so it
 * works once. `passkeyEmail` is the email resolveUser gave the passkey: if the
 * ticket changed mid-ceremony (sign-up started again in another tab), the
 * passkey and the account would disagree, so it's refused.
 */
export async function consumeSignupTicket(ctx: Ctx, passkeyEmail: string): Promise<NewAccount> {
  const account = live(await ctx.context.internalAdapter.consumeVerificationValue(ticketKey(await ticketFrom(ctx))));
  if (account.email !== passkeyEmail) throw noTicket();
  return account;
}

export function signupPlugin(code: string | null) {
  return {
    id: "tab-signup",
    endpoints: {
      startSignup: createAuthEndpoint("/sign-up/start", { method: "POST" }, async (ctx) => {
        const account = parseNewAccount(ctx.body, code);
        await assertEmailFree(ctx, account.email);
        const ticket = crypto.randomUUID();
        await ctx.context.internalAdapter.createVerificationValue({
          identifier: ticketKey(ticket),
          value: JSON.stringify(account),
          expiresAt: new Date(Date.now() + TICKET_MINUTES * 60_000),
        });
        const cookie = ctx.context.createAuthCookie(TICKET_COOKIE, { maxAge: TICKET_MINUTES * 60 });
        await ctx.setSignedCookie(cookie.name, ticket, ctx.context.secret, cookie.attributes);
        return ctx.json({ ok: true });
      }),
    },
  } satisfies BetterAuthPlugin;
}
