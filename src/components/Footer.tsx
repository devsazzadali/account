"use client";

// AccountStoreOne — footer. Every link points at a page that exists
// (the previous footer linked a dozen labels to "#").

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowUp, Clock, ShieldCheck } from "lucide-react";
import { BrandTile, BrandWordmark, DEFAULT_STORE_NAME } from "./BrandMark";
import { auth, AUTH_CHANGED_EVENT } from "@/src/lib/auth-client";

export function Footer({
  brand,
}: {
  brand?: { name: string; logoUrl: string | null; footerTagline: string };
}) {
  const scrollToTop = () => {
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  // WS7-13: the footer speaks to the viewer's actual state — guests are
  // offered Create Account / Sign In, signed-in buyers get their account
  // links, and Reset Password lives only on the login page. Same
  // session pattern as the mobile tab bar (guest set until resolved).
  const pathname = usePathname();
  const [signedIn, setSignedIn] = React.useState(false);
  React.useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const s = await auth.getSession();
        if (!cancelled) setSignedIn(!!s.data?.session?.user);
      } catch {
        if (!cancelled) setSignedIn(false);
      }
    };
    load();
    window.addEventListener(AUTH_CHANGED_EVENT, load);
    return () => {
      cancelled = true;
      window.removeEventListener(AUTH_CHANGED_EVENT, load);
    };
  }, [pathname]);

  return (
    <footer className="bg-[linear-gradient(180deg,#ffffff_0%,#eef7f1_100%)] text-slate-900 pt-12 md:pt-20 pb-10 relative overflow-hidden border-t border-slate-900/[0.07]">
      <div className="absolute bottom-0 left-1/2 -translate-x-1/2 w-[1000px] h-[300px] bg-primary-600/5 blur-[120px] rounded-full pointer-events-none"></div>

      <div className="container mx-auto px-4 max-w-7xl relative z-10">
        <div className="flex flex-col md:flex-row justify-between items-start md:items-center mb-10 md:mb-16 pb-10 md:pb-12 border-b border-slate-100">
          <div className="mb-8 md:mb-0">
            <div className="flex items-center gap-2 mb-4">
              <BrandTile size={40} logoUrl={brand?.logoUrl} name={brand?.name} />
              <span className="text-2xl font-display font-bold tracking-tight text-slate-900">
                <BrandWordmark
                  brand={brand}
                  accentClassName="text-primary-500"
                  builtin={<>Account<span className="text-primary-500">Store</span></>}
                />
              </span>
            </div>
            <p className="text-slate-500 text-sm max-w-md leading-relaxed">
              {brand?.footerTagline ??
                "Premium digital accounts and subscriptions from a single verified seller — every order protected by escrow, released 3 days after delivery."}
            </p>
          </div>

          <div className="flex flex-wrap gap-2.5">
            <div className="bg-white border border-primary-100 rounded-full px-4 py-2 flex items-center gap-2.5 text-xs text-slate-600 shadow-card">
              <Clock className="w-4 h-4 text-primary-600" />
              <span className="font-medium">Personal delivery by the store on every order</span>
            </div>
            <div className="bg-white border border-primary-100 rounded-full px-4 py-2 flex items-center gap-2.5 text-xs text-slate-600 shadow-card">
              <ShieldCheck className="w-4 h-4 text-primary-600" />
              <span className="font-medium">Escrow Buyer Protection on every order</span>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-8 md:gap-12 mb-12 md:mb-20">
          <div>
            <h3 className="font-display font-bold mb-6 text-slate-900 text-sm uppercase tracking-widest flex items-center gap-2">
              <div className="w-1.5 h-1.5 bg-primary-600 rounded-full"></div>
              Store
            </h3>
            <ul className="space-y-4 text-slate-500 text-sm">
              <li><Link href="/about" className="inline-block py-2.5 hover:text-primary-600 transition-colors">About Us</Link></li>
              <li><Link href="/pricing" className="inline-block py-2.5 hover:text-primary-600 transition-colors">Pricing</Link></li>
              <li><Link href="/product" className="inline-block py-2.5 hover:text-primary-600 transition-colors">Browse Products</Link></li>
              {signedIn ? (
                <>
                  <li><Link href="/dashboard" className="inline-block py-2.5 hover:text-primary-600 transition-colors">My Dashboard</Link></li>
                  <li><Link href="/dashboard?tab=orders" className="inline-block py-2.5 hover:text-primary-600 transition-colors">My Orders</Link></li>
                  <li><Link href="/dashboard?tab=wallet" className="inline-block py-2.5 hover:text-primary-600 transition-colors">My Wallet</Link></li>
                </>
              ) : (
                <li><Link href="/signup" className="inline-block py-2.5 hover:text-primary-600 transition-colors">Create Account</Link></li>
              )}
            </ul>
          </div>
          <div>
            <h3 className="font-display font-bold mb-6 text-slate-900 text-sm uppercase tracking-widest flex items-center gap-2">
              <div className="w-1.5 h-1.5 bg-teal-500 rounded-full"></div>
              Support
            </h3>
            <ul className="space-y-4 text-slate-500 text-sm">
              <li><Link href="/faq" className="inline-block py-2.5 hover:text-primary-600 transition-colors">FAQ</Link></li>
              <li><Link href="/track" className="inline-block py-2.5 hover:text-primary-600 transition-colors">Track Order</Link></li>
              <li><Link href="/buyer-protection" className="inline-block py-2.5 hover:text-primary-600 transition-colors">Buyer Protection</Link></li>
              {!signedIn && (
                <li><Link href="/login" className="inline-block py-2.5 hover:text-primary-600 transition-colors">Sign In</Link></li>
              )}
            </ul>
          </div>
          <div>
            <h3 className="font-display font-bold mb-6 text-slate-900 text-sm uppercase tracking-widest flex items-center gap-2">
              <div className="w-1.5 h-1.5 bg-primary-400 rounded-full"></div>
              Legal
            </h3>
            <ul className="space-y-4 text-slate-500 text-sm">
              <li><Link href="/terms" className="inline-block py-2.5 hover:text-primary-600 transition-colors">Terms of Service</Link></li>
              <li><Link href="/privacy" className="inline-block py-2.5 hover:text-primary-600 transition-colors">Privacy Policy</Link></li>
            </ul>
          </div>
          <div className="bg-slate-50 border border-slate-200 rounded-2xl p-6 flex flex-col items-center justify-center text-center shadow-sm">
            <div className="p-3 bg-primary-50 rounded-full border border-primary-100 mb-4">
              <ShieldCheck className="w-8 h-8 text-primary-600" />
            </div>
            <h4 className="font-display font-bold text-slate-900 mb-2">Escrow Protected</h4>
            <p className="text-[10px] text-slate-400 uppercase tracking-widest font-bold leading-relaxed">Payment held in escrow —<br />released 3 days after delivery</p>
          </div>
        </div>

        <div className="pt-10 border-t border-slate-100 flex flex-col md:flex-row justify-between items-center gap-6">
          <div className="flex gap-8 flex-wrap justify-center text-[10px] font-bold uppercase tracking-[0.2em] text-slate-400">
            <Link href="/buyer-protection" className="inline-block py-3 hover:text-primary-600 transition-colors">Buyer Protection</Link>
            {/* F-22: this link goes to the FAQ page — label it honestly
                (no standalone How It Works page exists). */}
            <Link href="/faq" className="inline-block py-3 hover:text-primary-600 transition-colors">FAQ</Link>
            <Link href="/terms" className="inline-block py-3 hover:text-primary-600 transition-colors">Terms</Link>
            <Link href="/privacy" className="inline-block py-3 hover:text-primary-600 transition-colors">Privacy</Link>
          </div>
          <div className="text-[10px] font-bold text-slate-300 uppercase tracking-widest">
            {`© 2026 ${brand?.name ?? DEFAULT_STORE_NAME}. All rights reserved.`}
          </div>
        </div>
      </div>

      {/* Scroll-top sits ABOVE the support-chat launcher in the
          bottom-right stack (WS9-F4) so the two never overlap or cover
          page content: mobile chat is at bottom-[5.75rem] (+52px),
          desktop at bottom-5 (+52px). */}
      <button
        onClick={scrollToTop}
        aria-label="Back to top"
        className="fixed bottom-40 right-3 sm:right-5 md:bottom-[5.75rem] md:right-5 w-11 h-11 sm:w-14 sm:h-14 bg-gradient-to-br from-primary-500 to-primary-700 text-white rounded-2xl shadow-cta hover:shadow-glow hover:scale-110 active:scale-95 transition-all duration-300 z-50 hidden md:flex items-center justify-center group"
      >
        <ArrowUp className="w-6 h-6 group-hover:-translate-y-1 transition-transform" />
      </button>
    </footer>
  );
}
