/**
 * Extra origins Better Auth accepts besides AUTH_URL's own, from
 * AUTH_TRUSTED_ORIGINS (comma-separated, empty by default). Needed only behind
 * a proxy that rewrites the Origin header, like a preview tunnel; a normal
 * deploy leaves it empty. Each entry must be an exact origin (`https://host`,
 * no path, no wildcard): a mistyped one makes every signed-in page and API call
 * fail (Better Auth is built on first use) instead of quietly trusting
 * something else.
 */
export function trustedOrigins(raw: string | undefined): string[] {
  const entries = (raw ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  return entries.map((entry) => {
    let origin: string | null = null;
    try {
      const url = new URL(entry);
      if ((url.protocol === "https:" || url.protocol === "http:") && !url.host.includes("*")) origin = url.origin;
    } catch {
      // not a URL; refused below
    }
    if (!origin || origin !== entry.replace(/\/$/, "")) {
      throw new Error(`AUTH_TRUSTED_ORIGINS: "${entry}" isn't an origin like https://tab.example.com (no path, no wildcard)`);
    }
    return origin;
  });
}
