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
import { Home, ShoppingBag, Wallet, User as UserIcon, Search as SearchIcon, LogIn, LayoutGrid } from "lucide-react";
import { auth, AUTH_CHANGED_EVENT } from "@/src/lib/auth-client";

function LayoutContent({
  children,
  cms,
}: {
  children: React.ReactNode;
  cms: StorefrontSettings;
}) {
  const { setSearchQuery } = useSearch();
  return (
    <div className="min-h-screen flex flex-col bg-[linear-gradient(180deg,#eafaf1_0%,#f3faf6_280px,#f7faf8_640px)] pb-[calc(7rem+env(safe-area-inset-bottom))] md:pb-0">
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
  const { setSearchOpen } = useSearch();
  // Auth-aware tabs (owner-flagged defect, 2026-12-05): a signed-out
  // guest has no orders, wallet or profile, so the bar must not offer
  // them. Guests get Home / Shop / Search / Sign In; the account tabs
  // appear only with a live session. Session state mirrors Header's
  // pattern (getSession + AUTH_CHANGED_EVENT + route changes); until
  // the first check resolves, the guest set is shown — never the
  // account set.
  const [signedIn, setSignedIn] = React.useState(false);
  React.useEffect(() => {
    let cancelled = false;
    const check = () => {
      auth.getSession().then(({ data: { session } }) => {
        if (!cancelled) setSignedIn(!!session?.user);
      }).catch(() => { if (!cancelled) setSignedIn(false); });
    };
    check();
    window.addEventListener(AUTH_CHANGED_EVENT, check);
    return () => {
      cancelled = true;
      window.removeEventListener(AUTH_CHANGED_EVENT, check);
    };
  }, [pathname]);
  // The dashboard's tabs live at /dashboard?tab=… — the bare pathname
  // can't tell them apart, so read the query once per navigation and
  // derive ONE active tab for the whole bar.
  const [search, setSearch] = React.useState("");
  React.useEffect(() => {
    const sync = () => setSearch(window.location.search);
    sync();
    // The dashboard's own sidebar switches panels via
    // history.replaceState (no navigation), which neither the
    // pathname dependency nor a bar tap observes — the dashboard
    // announces those switches so the highlighted tab stays truthful
    // (nav audit 2026-12-05).
    window.addEventListener("aso:dashboard-tab", sync);
    return () => window.removeEventListener("aso:dashboard-tab", sync);
  }, [pathname]);

  // Product and checkout pages own the bottom of the screen with their
  // sticky Total + Buy Now bar (reference design) — the tab bar steps
  // aside there instead of stacking on top of it.
  if (pathname?.startsWith("/product/") || pathname?.startsWith("/checkout/")) {
    return null;
  }

  const onOrders = pathname === "/dashboard" && search.includes("tab=orders");
  const onWallet = pathname === "/dashboard" && search.includes("tab=wallet");
  const active: "home" | "shop" | "orders" | "wallet" | "profile" | "signin" | null =
    pathname === "/"
      ? "home"
      : pathname === "/product"
        ? "shop"
        : onOrders
          ? "orders"
          : onWallet
            ? "wallet"
            : pathname === "/dashboard"
              ? "profile"
              : pathname === "/login"
                ? "signin"
                : null;

  return (
    <div
      onClick={() => window.setTimeout(() => setSearch(window.location.search), 60)}
      className="md:hidden fixed bottom-4 left-4 right-4 ios-glass border border-white/60 ios-rounded px-3 py-2 flex justify-between items-center z-[100] pb-safe-area shadow-popover"
    >
      {signedIn ? (
        <>
          <TabItem href="/" icon={<Home size={22} />} label="Home" isActive={active === "home"} />
          <TabItem href="/dashboard?tab=orders" icon={<ShoppingBag size={22} />} label="Orders" isActive={active === "orders"} />
          <TabItem href="/dashboard?tab=wallet" icon={<Wallet size={22} />} label="Wallet" isActive={active === "wallet"} />
          <TabItem href="/dashboard" icon={<UserIcon size={22} />} label="Profile" isActive={active === "profile"} />
        </>
      ) : (
        <>
          <TabItem href="/" icon={<Home size={22} />} label="Home" isActive={active === "home"} />
          <TabItem href="/product" icon={<LayoutGrid size={22} />} label="Shop" isActive={active === "shop"} />
          <TabButton icon={<SearchIcon size={22} />} label="Search" onClick={() => setSearchOpen(true)} />
          <TabItem href="/login" icon={<LogIn size={22} />} label="Sign In" isActive={active === "signin"} />
        </>
      )}
    </div>
  );
}

function TabButton({ icon, label, onClick }: { icon: React.ReactNode; label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className={`${tabBase} ${tabIdle}`} aria-label={label}>
      {icon}
      <span className="text-[10px] font-bold uppercase tracking-tight">{label}</span>
    </button>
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


