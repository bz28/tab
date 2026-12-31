import "server-only";

import { readScreen } from "@/lib/server/screens/read";
import { requireUser } from "@/lib/server/session";
import type { ScreenKey } from "@/lib/tab/screen";
import { ScreenView } from "@/lib/tab/store";

/**
 * A page's screen, read on the server as you (`readScreen`: only what it shows) and handed to the screens under it.
 * Every page in the app has one, so the store always knows which screen is on screen, and reads only that one again
 * after a change. (A sheet over a screen has none: the screen under it is the one on screen.)
 */
export async function Screen({ screen, children }: { screen: ScreenKey; children: React.ReactNode }) {
  const user = await requireUser();
  return <ScreenView view={await readScreen(user.id, screen)}>{children}</ScreenView>;
}
