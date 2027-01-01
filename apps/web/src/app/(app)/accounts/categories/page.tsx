import type { Metadata } from "next";

import { Screen } from "@/components/app-shell/screen";
import { CategoryManager } from "@/components/categories/category-manager";
import { categoriesBack } from "@/lib/tab/views";

export const metadata: Metadata = { title: "Categories · Tab" };

/**
 * Categories: from Insights' "Edit categories" and the laptop's sidebar first,
 * and from Accounts, Home's By category and the category picker too. `?back=`
 * is where its back link goes (a path in Tab only; anything else goes back to
 * Accounts). Each category's page, with its spend and Rename, Color, Merge and
 * Archive, is in Insights.
 */
export default async function CategoriesPage({ searchParams }: { searchParams: Promise<{ back?: string | string[] }> }) {
  const { back } = await searchParams;
  return (
    <Screen screen={{ screen: "categories" }}>
      <CategoryManager back={categoriesBack(typeof back === "string" ? back : undefined)} />
    </Screen>
  );
}

