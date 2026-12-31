import type { Metadata } from "next";

import { CategoryManager } from "@/components/categories/category-manager";
import { categoriesBack } from "@/lib/tab/views";

export const metadata: Metadata = { title: "Categories · Tab" };

/**
 * Categories lives under Accounts, and opens from Home's By category and the
 * category picker too: `?back=` is where its back link goes (a path in Tab
 * only; anything else goes back to Accounts).
 */
export default async function CategoriesPage({ searchParams }: { searchParams: Promise<{ back?: string | string[] }> }) {
  const { back } = await searchParams;
  return <CategoryManager back={categoriesBack(typeof back === "string" ? back : undefined)} />;
}

