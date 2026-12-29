"use client";

import Link from "next/link";
import { createContext, useContext } from "react";

/**
 * Split, Link or a share opened by its address is a page; one sheet's link to
 * another (Split → a share, a share → its payment's Link) then loads that page
 * in full. Over any other screen, the link opens the next sheet over the same
 * screen. (A sheet laid over a sheet that is itself a page can't be refreshed
 * after a save without Next reloading it, losing the notice and its Undo.)
 */
const OnSheetPage = createContext(false);

export function SheetPageFrame({ children }: { children: React.ReactNode }) {
  return <OnSheetPage.Provider value>{children}</OnSheetPage.Provider>;
}

export function SheetLink({ href, className, children }: { href: string; className?: string; children: React.ReactNode }) {
  const onPage = useContext(OnSheetPage);
  return onPage ? (
    <a href={href} className={className}>
      {children}
    </a>
  ) : (
    <Link href={href} className={className}>
      {children}
    </Link>
  );
}
