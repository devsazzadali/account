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

      {/* Main Content Container */}
      <div className="container mx-auto px-4 max-w-7xl relative">
           <div className="flex flex-col md:flex-row gap-6">
               {/* Sidebar - Overlaps Banner on Desktop - Only visible on Home (All Categories) */}
               {selectedCategory === 'All' && !searchQuery && (
                   <div className={`order-2 md:order-none w-full md:w-[280px] shrink-0 relative z-30 ${cms.hero.enabled ? "md:-mt-20" : "md:mt-8"}`}>
                       <Sidebar
                         aboutEnabled={cms.sections.about.enabled}
                         aboutTitle={cms.sections.about.title}
                       />
                   </div>
               )}
               
               {/* Main Content — leads on mobile (products first, the
                   store profile follows); desktop order unchanged. */}
               <div className={`order-1 md:order-none flex-1 min-w-0 pt-8`}>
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
           </div>
      </div>

      {/* Real-time Activity Feed — shows only real, payment-verified orders */}
      <ActivityFeed />
    </div>
  );
}
