/**
 * A simulated Face ID / Touch ID for end-to-end tests (J1 lands in PR 7).
 * Chrome's DevTools protocol adds a virtual passkey authenticator that
 * always verifies the user, so sign-up and sign-in run without a real device.
 *
 *   const auth = await addVirtualAuthenticator(page);
 *   // ...create an account, sign out, sign in with a passkey...
 *   await auth.remove();
 *
 * Chromium only. Typed structurally so it needs no Playwright import here.
 */

type CdpSession = {
  send(method: string, params?: Record<string, unknown>): Promise<unknown>;
  detach(): Promise<void>;
};
type PageLike = { context(): { newCDPSession(page: PageLike): Promise<CdpSession> } };

export async function addVirtualAuthenticator(page: PageLike) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  const { authenticatorId } = (await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  })) as { authenticatorId: string };
  return {
    authenticatorId,
    /** The passkeys the authenticator holds (one after sign-up). */
    async credentials() {
      const { credentials } = (await cdp.send("WebAuthn.getCredentials", { authenticatorId })) as { credentials: unknown[] };
      return credentials;
    },
    async remove() {
      await cdp.send("WebAuthn.removeVirtualAuthenticator", { authenticatorId });
      await cdp.detach();
    },
  };
}
