import type { Metadata } from "next";
import { StorePage } from "@/src/screens/StorePage";
import { getHomeData } from "@/src/lib/store-data";
import { getStorefrontSettings } from "@/src/lib/settings-store";

// The Shop page: the full catalog in the store's catalog view (header
// block, sticky Sort/Filters toolbar, category pills, product grid).
// This route used to be a stub that redirect("/")ed, which made the
// mobile tab bar's Shop tab land back on Home (owner report,
// 2026-12-05). It now renders the real catalog via StorePage's shop
// mode — the same MainContent catalog components the home page's
// category view uses, never a parallel catalog.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Shop | Account Store One",
  description:
    "Browse every digital account and subscription at Account Store One — escrow buyer protection on every order.",
  alternates: { canonical: "/product" },
};

export default async function ShopPage({
  searchParams,
}: {
  searchParams: Promise<{ category?: string }>;
}) {
  const data = await getHomeData(500);
  const cms = await getStorefrontSettings();
  // Category deep links (problem hunt L1, 2026-12-09): /product?category=
  // <Name> — and /category/<slug>, which redirects here — open the
  // catalog already filtered to that category. The name is validated
  // against the real category list (case-insensitive) so a stale or
  // mistyped link falls back to the full catalog instead of an empty
  // view; the canonical spelling is what the catalog filters by.
  const { category } = await searchParams;
  let initialCategory = "All";
  if (category) {
    const match = (data.categories ?? []).find(
      (c) => c.name.toLowerCase() === category.trim().toLowerCase(),
    );
    if (match) initialCategory = match.name;
  }
  return <StorePage initialData={data} cms={cms} shopMode initialCategory={initialCategory} />;
}
