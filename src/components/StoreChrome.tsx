"use client";

import React from "react";
import { usePathname } from "next/navigation";
import { Header } from "@/src/components/Header";
import { Footer } from "@/src/components/Footer";
import { AnnouncementBar } from "@/src/components/AnnouncementBar";
import { LiveSupportWidget } from "@/src/components/LiveSupportWidget";
import { SearchProvider, useSearch } from "@/src/components/SearchContext";
import type { StorefrontSettings } from "@/src/lib/store-types";
import Link from "next/link";
import { Home, ShoppingBag, Wallet, User as UserIcon } from "lucide-react";

function LayoutContent({
  children,
  cms,
}: {
  children: React.ReactNode;
  cms: StorefrontSettings;
}) {
  const { setSearchQuery } = useSearch();
  return (
    <div className="min-h-screen flex flex-col bg-[linear-gradient(180deg,#eafaf1_0%,#f3faf6_280px,#f7faf8_640px)] pb-20 md:pb-0">
      <AnnouncementBar announcement={cms.announcement} />
      <Header onSearch={setSearchQuery} brand={cms.brand} />
      <main className="flex-1">
        {children}
      </main>
      <Footer brand={cms.brand} />
      <MobileTabBar />
      <LiveSupportWidget storeName={cms.brand.name} />
    </div>
  );
}

export function StoreChrome({
  children,
  cms,
}: {
  children: React.ReactNode;
  cms: StorefrontSettings;
}) {
  return (
    <SearchProvider>
      <LayoutContent cms={cms}>{children}</LayoutContent>
    </SearchProvider>
  );
}

function MobileTabBar() {
  const pathname = usePathname();
  // The dashboard's tabs live at /dashboard?tab=… — the bare pathname
  // can't tell them apart, so read the query once per navigation and
  // derive ONE active tab for the whole bar.
  const [search, setSearch] = React.useState("");
  React.useEffect(() => {
    setSearch(window.location.search);
  }, [pathname]);

  // Product and checkout pages own the bottom of the screen with their
  // sticky Total + Buy Now bar (reference design) — the tab bar steps
  // aside there instead of stacking on top of it.
  if (pathname?.startsWith("/product/") || pathname?.startsWith("/checkout/")) {
    return null;
  }

  const onOrders = pathname === "/dashboard" && search.includes("tab=orders");
  const onWallet = pathname === "/dashboard" && search.includes("tab=wallet");
  const active: "home" | "orders" | "wallet" | "profile" | null =
    pathname === "/"
      ? "home"
      : onOrders
        ? "orders"
        : onWallet
          ? "wallet"
          : pathname === "/dashboard"
            ? "profile"
            : null;

  return (
    <div
      onClick={() => window.setTimeout(() => setSearch(window.location.search), 60)}
      className="md:hidden fixed bottom-4 left-4 right-4 ios-glass border border-white/60 ios-rounded px-3 py-2 flex justify-between items-center z-[100] pb-safe-area shadow-popover"
    >
        <TabItem href="/" icon={<Home size={22} />} label="Home" isActive={active === "home"} />
        <TabItem href="/dashboard?tab=orders" icon={<ShoppingBag size={22} />} label="Orders" isActive={active === "orders"} />
        <TabItem href="/dashboard?tab=wallet" icon={<Wallet size={22} />} label="Wallet" isActive={active === "wallet"} />
        <TabItem href="/dashboard" icon={<UserIcon size={22} />} label="Profile" isActive={active === "profile"} />
    </div>
  );
}

const tabBase =
  "flex flex-col items-center justify-center gap-1 min-w-[60px] min-h-[48px] px-2.5 rounded-2xl transition-all duration-300";
const tabActive = "text-[#1dbf73] bg-[#1dbf73]/10";
const tabIdle = "text-slate-400 active:bg-slate-900/5";

function TabItem({ href, icon, label, isActive }: { href: string, icon: React.ReactNode, label: string, isActive: boolean }) {
    return (
        <Link href={href} className={`${tabBase} ${isActive ? tabActive : tabIdle}`}>
            {icon}
            <span className="text-[10px] font-bold uppercase tracking-tight">{label}</span>
        </Link>
    );
}


