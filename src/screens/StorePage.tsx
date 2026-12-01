"use client";

import { useState } from "react";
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
}: {
  initialData?: HomeData;
  cms: StorefrontSettings;
}) {
  const [selectedCategory, setSelectedCategory] = useState("All");
  const { searchQuery } = useSearch();

  return (
    <div className="relative flex flex-col">
      {/* Hero — admin-controlled (Storefront CMS); hidden when disabled.
          Full hero on the store home; a slim brand band while browsing
          a category or search results, so offers lead on phones. */}
      {cms.hero.enabled && (
        <Banner hero={cms.hero} compact={selectedCategory !== "All" || !!searchQuery} />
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
          />
        </div>

        {/* Store profile band — Home (All Categories) only, same real
            /api/store/stats content as before, laid out as a row. */}
        {selectedCategory === 'All' && !searchQuery && (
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
