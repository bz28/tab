/**
 * Where a sheet's Back goes: a page in Tab named by `?back=`, or the default.
 * Never another site: the value is resolved the way a browser would (which
 * drops tabs and line breaks and reads "//" or "\\" as another host) and kept
 * only if it stays on Tab's own origin.
 */
export function backHref(back: string | string[] | undefined, fallback: string): string {
  if (typeof back !== "string" || !back.startsWith("/")) return fallback;
  const here = "http://tab.invalid";
  let url: URL;
  try {
    url = new URL(back, here);
  } catch {
    return fallback;
  }
  const out = `${url.pathname}${url.search}${url.hash}`;
  // Resolving drops dot segments, which can leave "//host" ("/.//evil.com"): keep only what reads back as itself, here.
  return url.origin === here && !out.startsWith("//") && new URL(out, here).href === url.href ? out : fallback;
}
