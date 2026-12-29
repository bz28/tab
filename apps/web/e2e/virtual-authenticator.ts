/**
 * A simulated Face ID / Touch ID for end-to-end tests (J1, and the signed-in
 * fixture every screen test uses: fixtures.ts).
 * Chrome's DevTools protocol adds a virtual passkey authenticator that
 * always verifies the user, so sign-up and sign-in run without a real device.
 *
 *   const auth = await addVirtualAuthenticator(page);
 *   // ...create an account, sign out, sign in with a passkey...
 *   await auth.remove();
 *
 * Chromium only.
 */

import type { Page } from "@playwright/test";

export async function addVirtualAuthenticator(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  const { authenticatorId } = await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  return {
    authenticatorId,
    /** The passkeys the authenticator holds (one after sign-up). */
    async credentials() {
      const { credentials } = await cdp.send("WebAuthn.getCredentials", { authenticatorId });
      return credentials;
    },
    async remove() {
      await cdp.send("WebAuthn.removeVirtualAuthenticator", { authenticatorId });
      await cdp.detach();
    },
  };
}
