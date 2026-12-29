import { passkeyClient } from "@better-auth/passkey/client";
import { createAuthClient } from "better-auth/react";

/** The browser side of sign-in. Talks to /api/auth on the same origin. */
export const authClient = createAuthClient({ plugins: [passkeyClient()] });
