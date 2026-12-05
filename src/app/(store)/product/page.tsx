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

export default async function ShopPage() {
  const data = await getHomeData(500);
  const cms = await getStorefrontSettings();
  return <StorePage initialData={data} cms={cms} shopMode />;
}
