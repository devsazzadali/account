"use client";

import { useMemo, useState } from "react";
import { Sidebar } from "../components/Sidebar";
import { MainContent } from "../components/MainContent";
import { Banner } from "../components/Banner";
import { StoreClosedBanner } from "../components/StoreClosedBanner";
import { ActivityFeed } from "../components/ActivityFeed";
import { useSearch } from "../components/SearchContext";
import type { HomeData, StorefrontSettings } from "../lib/store-types";

export function StorePage({
  initialData,
  cms,
  shopMode = false,
  initialCategory = "All",
}: {
  initialData?: HomeData;
  cms: StorefrontSettings;
  /** Shop mode (the /product route): the page IS the catalog — the
   *  full product listing in MainContent's catalog view, with the
   *  hero condensed to the slim brand band and no home-only sections
   *  (store-profile band, featured/trending rails). Category pills
   *  inside the catalog still switch categories in place. */
  shopMode?: boolean;
  /** Category the catalog opens on — set by the shop route from the
   *  ?category= deep link (problem hunt L1); "All" everywhere else. */
  initialCategory?: string;
}) {
  const [selectedCategory, setSelectedCategory] = useState(initialCategory);
  const { searchQuery } = useSearch();

  // Hero "Popular:" chips (spec 4.1): the catalog's real top
  // categories by product count — derived from the loaded products,
  // never a hand-written list.
  const topSearches = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of initialData?.products ?? []) {
      if (!p.category) continue;
      counts.set(p.category, (counts.get(p.category) ?? 0) + 1);
    }
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([name]) => name);
  }, [initialData?.products]);

  return (
    <div className="relative flex flex-col">
      {/* Hero — admin-controlled (Storefront CMS); hidden when disabled.
          Full hero on the store home; a slim brand band while browsing
          a category or search results, so offers lead on phones. */}
      {cms.hero.enabled && (
        <Banner hero={cms.hero} compact={shopMode || selectedCategory !== "All" || !!searchQuery} topSearches={topSearches} />
      )}

      {/* Shown only while the admin has the store hidden (Hide Shop) */}
      <StoreClosedBanner />

      {/* Main Content Container — full width (premium mint design):
          the catalog leads edge-to-edge like the reference layout;
          the store profile that used to sit in a left rail now closes
          the home as a full-width band under the catalog. */}
      <div id="store-results" className="container mx-auto px-4 max-w-7xl relative scroll-mt-24">
        <div className="pt-8">
          <MainContent
            selectedCategory={selectedCategory}
            setSelectedCategory={setSelectedCategory}
            initialProducts={initialData?.products}
            initialCategories={initialData?.categories}
            initialReviews={initialData?.reviews}
            sections={cms.sections}
            sectionOrder={cms.sectionOrder}
            forceCatalog={shopMode}
          />
        </div>

        {/* Store profile band — Home (All Categories) only, same real
            /api/store/stats content as before, laid out as a row. */}
        {!shopMode && selectedCategory === 'All' && !searchQuery && (
          <div className="pb-12">
            <Sidebar
              band
              aboutEnabled={cms.sections.about.enabled}
              aboutTitle={cms.sections.about.title}
            />
          </div>
        )}
      </div>

      {/* Real-time Activity Feed — shows only real, payment-verified orders */}
      <ActivityFeed />
    </div>
  );
}
