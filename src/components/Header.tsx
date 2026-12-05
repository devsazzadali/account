"use client";

import { Search, User, ShoppingCart, Menu, LayoutDashboard, ShoppingBag, Store, Gavel, Ticket, Megaphone, FileText, Tag, Share2, Settings, LogOut, ChevronDown, Bell, MessageSquare, Crown, ShieldCheck, MailWarning, X, Wallet, Loader2, CheckCircle2, Download } from "lucide-react";
import React, { useEffect, useState, useCallback, useRef } from "react";
import { toast } from "react-hot-toast";
import Link from "next/link";
import { useRouter, usePathname } from "next/navigation";
import { db } from "../lib/dbclient";
import { auth, AUTH_CHANGED_EVENT } from "../lib/auth-client";
import { AnimatePresence, motion } from "framer-motion";
import { GlobalSearch } from "./GlobalSearch";
import { useSearch } from "./SearchContext";
import { NotificationCenter } from "./NotificationCenter";
import { useRealtimeNotifications } from "../lib/useRealtimeNotifications";
import { lsGet, lsSet, lsRemove } from "@/src/lib/storage";
import { BrandWordmark } from "./BrandMark";
import { usePwaInstall } from "./PwaSetup";

export function Header({
  onSearch,
  brand,
}: {
  onSearch?: (query: string) => void;
  brand?: { name: string; logoUrl: string | null };
}) {
  // Search overlay open state is shared via SearchContext so the
  // mobile tab bar's Search tab opens this same overlay.
  const { searchOpen, setSearchOpen } = useSearch();
  const [user, setUser] = useState<any>(null);
  const [profile, setProfile] = useState<any>(null);
  const [searchValue, setSearchValue] = useState("");
  const [revenue, setRevenue] = useState(0);
  const [loading, setLoading] = useState(true);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const [verifyState, setVerifyState] = useState<"idle" | "sending" | "sent">("idle");
  // WS7-17: the search shortcut hint names the keys this device
  // actually has (⌘ on Apple, Ctrl elsewhere).
  const [shortcutLabel, setShortcutLabel] = useState("⌘ K");
  useEffect(() => {
    setShortcutLabel(/Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent) ? "⌘ K" : "Ctrl K");
  }, []);
  const router = useRouter();
  const pathname = usePathname();
  // PWA install affordance (ধাপ ৫ঙ) — rendered inside the header menus
  // only; the provider owns prompt state, dismissal and installed state.
  const { showInstall, requestInstall } = usePwaInstall();

  // Profile dropdown: close on outside click / Escape (F-08 — the menu
  // used to be hover-only and could not be closed by clicking).
  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  // F-03: the VERIFY EMAIL pill now actually re-sends the verification
  // email through Neon Auth and reports the server's real answer.
  const handleResendVerification = async () => {
    if (!user?.email || verifyState === "sending") return;
    setVerifyState("sending");
    const { error } = await auth.sendVerificationEmail(user.email);
    if (error) {
      setVerifyState("idle");
      toast.error(`Verification email could not be sent: ${error.message}`);
    } else {
      setVerifyState("sent");
      toast.success(`Verification email sent to ${user.email} — check your inbox.`);
    }
  };
  const { notifications, unreadCount, markAllRead, markRead } = useRealtimeNotifications(user?.id);

  // F-25 (R3): a real wallet-balance chip for signed-in customers —
  // live balance from /api/wallet, refreshed periodically, linking to
  // the Wallet panel. (No cart: the store is single-item BUY NOW.)
  const [walletBalance, setWalletBalance] = useState<number | null>(null);
  const isCustomer = !!profile && profile.role !== "admin" && profile.role !== "moderator";
  useEffect(() => {
    if (!user?.id || !isCustomer) return;
    let cancelled = false;
    const load = () =>
      fetch("/api/wallet", { credentials: "same-origin" })
        .then((r) => (r.ok ? r.json() : null))
        .then((j) => {
          if (!cancelled && j) setWalletBalance(Number(j.wallet?.balance ?? j.balance) || 0);
        })
        .catch(() => {});
    load();
    const t = setInterval(load, 30000);
    return () => {
      cancelled = true;
      clearInterval(t);
    };
  }, [user?.id, isCustomer]);

  // Ctrl+K shortcut; Escape closes the search modal (its button is
  // labelled ESC, so the key must actually do it too). The mobile tab
  // bar's Explore button dispatches "aso:open-search" to open the same
  // modal (the tab bar lives outside this component's tree).
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        setSearchOpen(true);
      }
      if (e.key === "Escape") setSearchOpen(false);
    };
    const openSearch = () => setSearchOpen(true);
    window.addEventListener("keydown", handler);
    window.addEventListener("aso:open-search", openSearch);
    return () => {
      window.removeEventListener("keydown", handler);
      window.removeEventListener("aso:open-search", openSearch);
    };
  }, []);

  // WS5-F5: the header must reflect session reality WITHOUT a manual
  // reload — in both directions (it kept showing a signed-in user after
  // sign-out, and a signed-out state after sign-up, until navigation).
  // Refetch triggers: auth actions (the auth client dispatches
  // AUTH_CHANGED_EVENT), window focus, and every route change — on top
  // of the existing initial check + 20s poll below.
  const applySession = useCallback((session: any) => {
    setUser(session?.user ?? null);
    if (session?.user) {
      fetchProfile(session.user.id);
    } else {
      setProfile(null);
      setWalletBalance(null);
    }
    setLoading(false);
  }, []);

  const refetchSession = useCallback(() => {
    auth.refreshSession().then(applySession).catch(() => setLoading(false));
  }, [applySession]);

  useEffect(() => {
    // 1. Initial Session Check
    auth.getSession().then(({ data: { session } }) => {
      if (session?.user) {
        setUser(session.user);
        fetchProfile(session.user.id);
      }
      setLoading(false);
    });

    // 2. Auth State Listener
    const { data: { subscription } } = auth.onAuthStateChange((event, session) => {
      setUser(session?.user ?? null);

      if (session?.user) {
        fetchProfile(session.user.id);
      } else if (event === 'SIGNED_OUT') {
        // ONLY clear on explicit sign out, not on initial load transients
        setProfile(null);
        lsRemove("userRole");
        lsRemove("username");
      }
    });

    // 3. Immediate refetch on auth actions + window focus (WS5-F5)
    const onFocus = () => refetchSession();
    window.addEventListener(AUTH_CHANGED_EVENT, refetchSession);
    window.addEventListener("focus", onFocus);

    return () => {
      subscription.unsubscribe();
      window.removeEventListener(AUTH_CHANGED_EVENT, refetchSession);
      window.removeEventListener("focus", onFocus);
    };
  }, [refetchSession]);

  // 4. Route change → refetch (WS5-F5): covers sign-in/out flows that
  // navigate with a soft push instead of a full page load.
  useEffect(() => {
    refetchSession();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  async function fetchProfile(userId: string) {
    const { data } = await db.from('profiles').select('*').eq('id', userId).single();
    if (data) {
      setProfile(data);
      lsSet("userRole", data.role || "user");
      lsSet("username", data.username || "User");
    }
  }

  useEffect(() => {
    async function fetchRevenue() {
        if (profile?.role !== "admin") return;
        try {
            const now = new Date();
            const firstDay = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
            const { data, error } = await db.from('orders').select('total_price').gte('created_at', firstDay);
            if (error) throw error;
            if (data) {
                const total = data.reduce((acc, o) => acc + Number(o.total_price), 0);
                setRevenue(total);
            }
        } catch (err) { console.error("Revenue error:", err); }
    }
    fetchRevenue();
  }, [profile]);

  const handleSearchChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    setSearchValue(val);
    if (onSearch) onSearch(val);
  };

  const handleLogout = async () => {
    // WS5-F5: reflect the sign-out in THIS header immediately — don't
    // wait for a poll, a refetch or the navigation to catch up.
    setUser(null);
    setProfile(null);
    setWalletBalance(null);
    setMenuOpen(false);
    await auth.signOut();
    lsRemove("userRole");
    lsRemove("username");
    router.push("/login");
  };

  const isEmailConfirmed = user?.email_confirmed_at;

  return (
    <>
    {/* Global Search Modal */}
    <AnimatePresence>
      {searchOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-[200] flex items-start justify-center pt-20 px-4"
        >
          <div className="absolute inset-0 bg-slate-900/40 backdrop-blur-sm" onClick={() => setSearchOpen(false)} />
          <motion.div
            initial={{ opacity: 0, y: -20, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -10, scale: 0.96 }}
            className="relative z-10 w-full max-w-2xl bg-white rounded-3xl shadow-popover border border-slate-900/[0.07] overflow-hidden max-h-[70vh] flex flex-col"
          >
            <GlobalSearch onClose={() => setSearchOpen(false)} />
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
    <header className="glass border-b border-slate-900/[0.07] shadow-header sticky top-0 z-50 font-sans transition-all duration-300">
      <div className="container mx-auto px-4 h-16 flex items-center justify-between max-w-7xl gap-2 sm:gap-4">
        {/* Logo */}
        <div className="flex items-center gap-2 shrink-0">
          <Link href="/" className="flex items-center gap-2 group py-2 -my-2">
            {brand?.logoUrl ? (
              <img
                src={brand.logoUrl}
                alt={brand.name}
                className="w-9 h-9 rounded-lg object-cover border border-primary-500/20"
              />
            ) : (
              <span className="bg-gradient-to-br from-primary-500 to-teal-600 p-2 rounded-xl shadow-cta group-hover:shadow-glow transition-shadow">
                 <Store className="w-5 h-5 text-white" />
              </span>
            )}
            <span className="font-display font-bold text-xl tracking-tight text-ink group-hover:text-primary-600 transition-colors whitespace-nowrap">
              <BrandWordmark
                brand={brand}
                accentClassName="text-gradient"
                builtin={<>Account<span className="text-gradient">Store</span></>}
              />
            </span>
          </Link>
        </div>

        {/* Desktop nav — the reference header's text links. Only links
            with a real destination: Marketplace (the store home),
            My Account (the dashboard, or login when signed out) and
            Help (the FAQ page). There is no standalone Categories
            route — categories live on the home page — so no link is
            faked for it. */}
        <nav className="hidden xl:flex items-center gap-1 shrink-0 ml-2" aria-label="Store">
          <Link href="/" className="px-3 py-2 text-sm font-semibold text-slate-900 border-b-2 border-primary-600">Store</Link>
          <Link href={user ? "/dashboard" : "/login"} className="px-3 py-2 text-sm font-semibold text-slate-500 hover:text-slate-900 border-b-2 border-transparent transition-colors">My Account</Link>
          <Link href="/faq" className="px-3 py-2 text-sm font-semibold text-slate-500 hover:text-slate-900 border-b-2 border-transparent transition-colors">Help</Link>
        </nav>

        {/* Search Bar — opens modal. PA-3 / WS9 (768–1024px band): in
            this band the header must stay ONE line — the search pill is
            flex-1 + min-w-0 so it shrinks and truncates instead of
            wrapping, the VERIFY EMAIL pill and the wallet chip wait for
            xl/lg, the account name block waits for lg, and below lg the
            full-width search band under the bar (further down) plus the
            search icon keep search fully usable. */}
        <button
          onClick={() => setSearchOpen(true)}
          className="hidden lg:flex flex-1 min-w-0 max-w-xl mx-4 items-center gap-3 bg-white/70 border border-slate-900/[0.08] shadow-[inset_0_1px_3px_rgba(15,23,42,0.05)] rounded-full pl-5 pr-4 py-2.5 text-sm text-slate-400 hover:bg-white hover:border-primary-300 hover:shadow-card hover:text-slate-500 transition-all duration-300 group"
        >
          <Search className="w-4 h-4 text-slate-400 group-hover:text-primary-600 transition-colors" />
          <span className="flex-1 text-left text-sm font-medium truncate">Search accounts, subscriptions...</span>
          <span className="text-[9px] font-black text-slate-300 border border-slate-200 rounded-lg px-2 py-1 bg-white">{shortcutLabel}</span>
        </button>

        {/* Right Actions */}
        <div className="flex items-center gap-1 sm:gap-4 shrink-0">
          {/* (Premium redesign 2026-12-05, Adopt #3: the duplicate
              mobile search icon that lived here is removed — the
              full-width search band under this bar is the single
              mobile search entry; one search field per screen.) */}
          {user && !isEmailConfirmed && (
            <button
              type="button"
              onClick={handleResendVerification}
              disabled={verifyState === "sending"}
              title={verifyState === "sent" ? `Verification email sent to ${user.email}` : `Resend the verification email to ${user.email}`}
              className="hidden xl:flex items-center gap-2 px-3 py-1.5 bg-amber-50 border border-amber-200 rounded-full text-[10px] font-black text-amber-700 uppercase tracking-widest hover:bg-amber-100 transition-colors disabled:opacity-60"
            >
               {verifyState === "sending" ? <Loader2 size={14} className="animate-spin" /> : verifyState === "sent" ? <CheckCircle2 size={14} /> : <MailWarning size={14} />}
               {verifyState === "sending" ? "Sending…" : verifyState === "sent" ? "Email Sent" : "Verify Email"}
            </button>
          )}

          {/* F-24: the static "EN | USD" block was removed — the store has
              no language/currency switching system, and a fake control is
              worse than none. */}

          {!loading && user ? (
            <>
                {/* Mobile comms access (2026-12-05 comms round-trip test):
                    the desktop cluster below is hidden under md, which left
                    phone buyers with NO way to open the notifications panel
                    or jump to messages. Same components, same props — just
                    mounted for small screens too. */}
                <div className="flex md:hidden items-center gap-2 text-slate-500">
                    <Link
                        href="/dashboard?tab=messages"
                        title="Messages"
                        aria-label="Open messages"
                        className="hover:text-primary-600 transition-colors"
                    >
                        <MessageSquare className="w-5 h-5" />
                    </Link>
                    <div className="relative">
                        <NotificationCenter
                          notifications={notifications}
                          unreadCount={unreadCount}
                          onMarkAllRead={markAllRead}
                          onMarkRead={markRead}
                        />
                    </div>
                </div>

                <div className="hidden md:flex items-center gap-2 lg:gap-4 text-slate-500">
                    {isCustomer && walletBalance !== null && (
                      <Link
                        href="/dashboard?tab=wallet"
                        title="Your wallet balance — open Wallet"
                        aria-label="Open wallet"
                        className="hidden lg:flex items-center gap-2 px-3 py-1.5 rounded-full bg-primary-50 border border-primary-100 text-primary-700 hover:bg-primary-100 transition-colors"
                      >
                        <Wallet size={14} className="text-primary-600" />
                        <span className="text-[12px] font-black">${walletBalance.toFixed(2)}</span>
                      </Link>
                    )}
                    <Link
                        href="/dashboard?tab=messages"
                        title="Messages"
                        aria-label="Open messages"
                        className="hover:text-primary-600 transition-colors hover:animate-float"
                    >
                        <MessageSquare className="w-5 h-5" />
                    </Link>
                    <div className="relative">
                        <NotificationCenter
                          notifications={notifications}
                          unreadCount={unreadCount}
                          onMarkAllRead={markAllRead}
                          onMarkRead={markRead}
                        />
                    </div>
                </div>

                {/* User Profile Dropdown — click-controlled (F-08): the
                    toggle opens AND closes it, choosing an item closes it,
                    and every item deep-links to its dashboard panel. */}
                <div className="relative group" ref={menuRef}>
                    <button
                        type="button"
                        onClick={() => setMenuOpen((v) => !v)}
                        aria-expanded={menuOpen}
                        aria-haspopup="menu"
                        className="flex items-center gap-3 focus:outline-none py-2 px-1"
                    >
                        <div className="hidden lg:block text-right">
                            <div className="text-sm font-black text-slate-900 flex items-center justify-end gap-2">
                                {profile?.username || user.email.split('@')[0]}
                                {profile?.is_premium && <Crown size={14} className="text-amber-500 fill-amber-500" />}
                            </div>
                            <div className="text-[10px] text-primary-600 font-bold tracking-wider uppercase flex items-center justify-end gap-1">
                                {profile?.role === "admin" ? "Admin" : profile?.role === "moderator" ? "Manager" : profile?.is_premium ? "Premium Member" : "Buyer"}
                            </div>
                        </div>
                        <div className={`w-10 h-10 rounded-xl ${profile?.is_premium ? 'bg-amber-500' : 'bg-primary-600'} flex items-center justify-center text-white font-black shadow-lg border-2 border-white ring-2 ring-transparent group-hover:ring-primary-500/30 transition-all`}>
                        {(profile?.username || user.email).charAt(0).toUpperCase()}
                        </div>
                    </button>

                    {/* Dropdown Menu */}
                    <div className={`absolute right-0 top-full mt-2 w-72 bg-white rounded-2xl border border-slate-900/[0.07] transition-all duration-300 z-50 transform origin-top-right overflow-hidden shadow-popover ${menuOpen ? "opacity-100 visible translate-y-0" : "opacity-0 invisible translate-y-2 pointer-events-none"}`}>
                        <div className={`p-5 border-b border-slate-100 ${profile?.is_premium ? 'bg-amber-50/50' : 'bg-slate-50/50'}`}>
                            <div className="flex items-center gap-4">
                                <div className={`w-12 h-12 rounded-2xl ${profile?.is_premium ? 'bg-amber-500' : 'bg-primary-600'} flex items-center justify-center text-white font-black text-xl shadow-lg border-2 border-white`}>
                                {(profile?.username || user.email).charAt(0).toUpperCase()}
                                </div>
                                <div className="flex-1 overflow-hidden">
                                    <div className="font-black text-slate-900 truncate flex items-center gap-2">
                                       {profile?.username || user.email.split('@')[0]}
                                       {profile?.is_premium && <Crown size={14} className="text-amber-500 shrink-0" />}
                                    </div>
                                    <div className="text-[10px] text-primary-600 font-bold uppercase tracking-widest flex items-center gap-1.5">
                                        <div className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></div>
                                        Signed In
                                    </div>
                                </div>
                            </div>
                        </div>

                        <div className="p-2 space-y-1 bg-white">
                            {profile?.role === "admin" || profile?.role === "moderator" ? (
                                profile?.role === "admin" ? (
                                <>
                                    <DropdownItem href="/admin" onNavigate={() => setMenuOpen(false)} icon={<Store size={18} className="text-primary-600" />} label="Dashboard" />
                                    <DropdownItem href="/admin/orders" onNavigate={() => setMenuOpen(false)} icon={<ShoppingBag size={18} className="text-amber-500" />} label="Orders" />
                                    <DropdownItem href="/admin/settings" onNavigate={() => setMenuOpen(false)} icon={<Settings size={18} className="text-slate-500" />} label="Settings" />
                                </>
                                ) : (
                                <>
                                    {/* WS7-14: managers see only the surface
                                        their role can actually open. */}
                                    <DropdownItem href="/admin/orders" onNavigate={() => setMenuOpen(false)} icon={<ShoppingBag size={18} className="text-amber-500" />} label="Orders" />
                                </>
                                )
                            ) : (
                                <>
                                    <DropdownItem href="/dashboard?tab=dashboard" onNavigate={() => setMenuOpen(false)} icon={<LayoutDashboard size={18} />} label="Dashboard" />
                                    <DropdownItem href="/dashboard?tab=orders" onNavigate={() => setMenuOpen(false)} icon={<ShoppingBag size={18} className="text-primary-600" />} label="My Orders" />
                                    <DropdownItem href="/dashboard?tab=wallet" onNavigate={() => setMenuOpen(false)} icon={<Wallet size={18} className="text-emerald-500" />} label="Wallet" />
                                    <DropdownItem href="/dashboard?tab=messages" onNavigate={() => setMenuOpen(false)} icon={<MessageSquare size={18} className="text-blue-500" />} label="Messages" />
                                    <DropdownItem href="/dashboard?tab=security" onNavigate={() => setMenuOpen(false)} icon={<ShieldCheck size={18} className="text-slate-500" />} label="Account & Security" />
                                </>
                            )}
                        </div>

                        {showInstall && (
                            <div className="p-2 border-t border-slate-100 bg-white">
                                <button
                                    type="button"
                                    onClick={() => { setMenuOpen(false); requestInstall(); }}
                                    className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-semibold text-slate-700 hover:bg-primary-50 hover:text-primary-700 transition-colors"
                                >
                                    <Download size={18} className="text-primary-600" />
                                    Install App
                                </button>
                            </div>
                        )}

                        <div className="p-3 border-t border-slate-100 bg-slate-50/50">
                            <button 
                                onClick={handleLogout}
                                className="w-full bg-slate-900 hover:bg-red-600 text-white text-[11px] font-black uppercase tracking-widest py-3 rounded-xl flex items-center justify-center gap-2 transition-all duration-300 shadow-lg shadow-slate-900/20"
                            >
                                <LogOut size={14} />
                                Sign Out
                            </button>
                        </div>
                    </div>
                </div>
            </>
          ) : !loading && (
            <div className="flex items-center gap-2">
               <Link href="/login" className="hidden lg:block text-slate-600 hover:text-primary-600 font-bold text-sm px-4 py-3 transition-colors">
                 Login
               </Link>
               <Link href="/signup" className="btn-primary px-4 sm:px-6 py-3 min-h-[44px] rounded-xl text-[12px] font-black uppercase tracking-widest hidden min-[420px]:flex items-center gap-2 active:scale-95">
                 <User className="w-4 h-4" />
                 <span className="hidden sm:inline">Create Account</span>
                 <span className="sm:hidden">Sign Up</span>
               </Link>
            </div>
          )}
          
          <button
            className="md:hidden min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors"
            onClick={() => setMobileOpen((v) => !v)}
            aria-label="Toggle menu"
            aria-expanded={mobileOpen}
          >
            {mobileOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
          </button>
        </div>
      </div>
      {/* Mobile search band — the reference design's mint header block:
          below the logo row, a soft mint→teal gradient carries a white
          search pill that opens the same search modal. Desktop keeps
          its inline search bar instead. */}
      <div className="lg:hidden bg-gradient-to-r from-primary-100 via-emerald-50 to-teal-100/80 px-4 pb-3.5 pt-1">
        <button
          type="button"
          onClick={() => setSearchOpen(true)}
          aria-label="Search digital accounts"
          className="w-full flex items-center gap-3 bg-white rounded-2xl pl-4 pr-4 py-3 text-sm text-slate-400 shadow-card border border-white text-left active:scale-[0.99] transition-transform"
        >
          <Search className="w-4.5 h-4.5 text-primary-600 shrink-0" />
          <span className="font-medium">Search digital accounts…</span>
        </button>
      </div>
      {mobileOpen && (
        <nav className="md:hidden border-t border-slate-100 bg-white px-4 py-2 flex flex-col">
          {[
            { href: "/", label: "Home" },
            { href: "/about", label: "About" },
            { href: "/faq", label: "FAQ" },
            { href: "/buyer-protection", label: "Buyer Protection" },
            ...(user
              ? [{ href: "/dashboard", label: "My Dashboard" }]
              : [
                  { href: "/login", label: "Login" },
                  { href: "/signup", label: "Sign Up" },
                ]),
          ].map((l) => (
            <Link
              key={l.href + l.label}
              href={l.href}
              onClick={() => setMobileOpen(false)}
              className="py-3.5 min-h-[44px] flex items-center text-sm font-semibold text-slate-700 hover:text-primary-600 border-b border-slate-50 last:border-0"
            >
              {l.label}
            </Link>
          ))}
          {showInstall && (
            <button
              type="button"
              onClick={() => { setMobileOpen(false); requestInstall(); }}
              className="py-3.5 min-h-[44px] text-sm font-semibold text-primary-700 hover:text-primary-800 border-b border-slate-50 last:border-0 flex items-center gap-2 text-left"
            >
              <Download size={16} />
              Install App
            </button>
          )}
        </nav>
      )}
    </header>
    </>
  );
}

function DropdownItem({ href, icon, label, onNavigate }: { href: string, icon: React.ReactNode, label: string, onNavigate?: () => void }) {
    return (
        <Link href={href} onClick={onNavigate} className="flex items-center gap-3 px-3 py-2.5 rounded-xl text-[13px] text-slate-600 hover:text-slate-900 hover:bg-slate-50 transition-all group">
            <span className="w-6 flex justify-center text-slate-400 group-hover:text-primary-600 transition-colors">
                {icon}
            </span>
            <span className="font-bold">{label}</span>
        </Link>
    )
}

