"use client";

import React, { useState } from "react";
import { Sparkles, ArrowRight, Search, Zap, ShieldCheck, Headphones } from "lucide-react";
import type { StorefrontSettings } from "@/src/lib/store-types";
import { splitStoreName } from "./BrandMark";
import { useSearch } from "./SearchContext";

/** Trust chips under the hero search (reference design). Every claim is
 *  a real store property (WS7 honesty pass, 2026-12-05): every product
 *  in this store is delivered manually by the store itself, escrow
 *  holds every order's payment until delivery is confirmed, and the
 *  support desk answers every day — no "instant" or "24/7" claims the
 *  store does not actually keep. */
const TRUST_CHIPS = [
  { icon: Zap, title: "Personal Delivery", sub: "Sent by the store, usually within a few hours" },
  { icon: ShieldCheck, title: "Secure Escrow", sub: "Buyer protection & dispute support" },
  { icon: Headphones, title: "Support Every Day", sub: "We reply within a few hours" },
];

/** Storefront hero (Storefront CMS). All copy/imagery comes from the
 *  admin-resolved hero settings; with nothing customized it renders the
 *  original designed hero exactly. A dedicated hero image wins over the
 *  store banner (which remains the fallback, as before). */
export function Banner({
  hero,
  compact = false,
}: {
  hero: StorefrontSettings["hero"];
  /** Compact band for browse views (a category is selected or a search
   *  is active): the full marketing hero leads the store home, but while
   *  browsing it would push the products a full fold down the phone
   *  screen — so there it condenses to a slim brand band and the offers
   *  lead instead. Same CMS copy, condensed composition. */
  compact?: boolean;
}) {
  const headline = hero.headline ? splitStoreName(hero.headline) : null;
  const { setSearchQuery } = useSearch();
  const [heroQuery, setHeroQuery] = useState("");
  const submitHeroSearch = (e: React.FormEvent) => {
    e.preventDefault();
    // Same SearchContext the header modal and the in-page box drive:
    // submitting switches the storefront to the Search Results view.
    setSearchQuery(heroQuery.trim());
    document
      .getElementById("store-results")
      ?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  if (compact) {
    return (
      <div className="relative overflow-hidden w-full bg-[linear-gradient(180deg,#f4faf6_0%,#eef6f1_100%)] border-b border-slate-900/[0.07]">
        <div className="absolute top-[-60%] left-[-10%] w-[50%] h-[220%] bg-primary-500/10 blur-[100px] rounded-full pointer-events-none"></div>
        <div className="absolute top-[20%] right-[-10%] w-[50%] h-[220%] bg-teal-500/10 blur-[100px] rounded-full pointer-events-none"></div>
        <div className="container mx-auto px-4 max-w-7xl relative z-10 py-6 md:py-8 flex items-center justify-center">
          <h1 className="text-[1.7rem] leading-none sm:text-4xl font-display font-bold tracking-tight text-slate-900 italic text-center">
            {headline ? (
              <>
                {headline.head}
                {headline.head ? " " : ""}
                <span className="bg-gradient-to-r from-primary-600 via-emerald-500 to-teal-500 bg-clip-text text-transparent">{headline.tail}</span>
              </>
            ) : (
              <>Account<span className="bg-gradient-to-r from-primary-600 via-emerald-500 to-teal-500 bg-clip-text text-transparent">Store</span></>
            )}
          </h1>
        </div>
      </div>
    );
  }

  return (
    <div
      className="relative overflow-hidden w-full bg-[linear-gradient(180deg,#f7fbf8_0%,#edf6f0_52%,#f4f8f5_100%)] border-b border-slate-900/[0.07]"
    >
      {hero.imageUrl && (
        <img src={hero.imageUrl} alt="" aria-hidden className="absolute inset-0 w-full h-full object-cover" />
      )}
      {/* Background Gradient Orbs — mint and teal, the brand's own hues */}
      <div className="absolute top-[-20%] left-[-10%] w-[50%] h-[150%] bg-primary-500/[0.13] blur-[120px] rounded-full pointer-events-none"></div>
      <div className="absolute top-[20%] right-[-10%] w-[50%] h-[150%] bg-teal-500/[0.11] blur-[120px] rounded-full pointer-events-none"></div>
      <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[70%] h-40 bg-white/50 blur-[90px] rounded-full pointer-events-none"></div>

      {/* Fine dot lattice — pure CSS, no external texture fetch */}
      <div
        className="absolute inset-0 opacity-[0.35] pointer-events-none"
        style={{
          backgroundImage: "radial-gradient(rgba(12, 76, 46, 0.055) 1px, transparent 1.4px)",
          backgroundSize: "22px 22px",
          maskImage: "radial-gradient(ellipse 90% 80% at 50% 20%, black 30%, transparent 75%)",
          WebkitMaskImage: "radial-gradient(ellipse 90% 80% at 50% 20%, black 30%, transparent 75%)",
        }}
      ></div>
      {/* Bottom fade so the hero melts into the page instead of cutting */}
      <div className="absolute bottom-0 left-0 right-0 h-16 bg-gradient-to-b from-transparent to-[#f4f8f5] pointer-events-none"></div>

      <div className="container mx-auto px-4 max-w-7xl relative z-10 flex items-center justify-center py-10 md:py-14">

        {/* Main Content Area */}
        <div className="flex flex-col items-center justify-center text-center space-y-5">

          {/* Badge */}
          {hero.badgeText && (
            <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-white/85 backdrop-blur border border-primary-200/70 ring-1 ring-white/70 text-primary-700 text-[13px] font-semibold tracking-wide shadow-[0_4px_16px_-6px_rgba(23,153,92,0.25)]">
              <Sparkles className="w-4 h-4 text-primary-500" />
              <span>{hero.badgeText}</span>
            </div>
          )}

          {/* Heading — an admin-set headline keeps the wordmark
              treatment; the built-in default is now the reference
              design's marketing headline (buy-side only: this store
              sells its own products, it does not buy). */}
          {headline ? (
            <h1 className="text-[2.6rem] leading-[1.04] sm:text-6xl md:text-7xl lg:text-8xl font-display font-bold tracking-tight text-slate-900 italic">
              {headline.head}
              {headline.head ? " " : ""}
              <span className="bg-gradient-to-r from-primary-600 via-emerald-500 to-teal-500 bg-clip-text text-transparent">{headline.tail}</span>
            </h1>
          ) : (
            <h1 className="text-4xl leading-[1.08] sm:text-5xl md:text-6xl font-display font-bold tracking-tight text-slate-900 max-w-3xl">
              Buy Digital Accounts,{" "}
              <span className="bg-gradient-to-r from-primary-600 via-emerald-500 to-teal-500 bg-clip-text text-transparent">Safely &amp; Securely</span>
            </h1>
          )}

          {/* Subheading */}
          <p className="text-slate-500 text-base sm:text-lg md:text-xl font-sans font-light max-w-xl md:max-w-2xl mx-auto leading-relaxed px-1">
            {hero.subheadline}
          </p>

          {/* Hero search — the reference design's centrepiece. A real
              form over the same SearchContext as every other search
              surface; submitting switches to the results view. */}
          <form
            onSubmit={submitHeroSearch}
            className="w-full max-w-xl flex items-center gap-2 bg-white rounded-full p-1.5 shadow-panel border border-primary-100 focus-within:ring-4 focus-within:ring-primary-500/15 focus-within:border-primary-300 transition-all"
            role="search"
          >
            <Search className="w-5 h-5 text-slate-300 ml-3 shrink-0" />
            <input
              type="text"
              value={heroQuery}
              onChange={(e) => setHeroQuery(e.target.value)}
              placeholder="Search accounts, platforms, tools…"
              aria-label="Search accounts, platforms, tools"
              className="flex-1 min-w-0 bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none py-2.5"
            />
            <button
              type="submit"
              className="btn-primary shrink-0 px-6 py-3 min-h-[44px] rounded-full text-[12px] font-black uppercase tracking-widest active:scale-95"
            >
              Search
            </button>
          </form>

          {/* Trust chips */}
          <div className="flex flex-wrap items-stretch justify-center gap-2.5 sm:gap-3 pt-1">
            {TRUST_CHIPS.map((chip) => (
              <div
                key={chip.title}
                className="flex items-center gap-3 bg-white/85 backdrop-blur rounded-2xl border border-primary-100/80 shadow-card px-4 py-3 text-left"
              >
                <span className="w-9 h-9 rounded-full bg-gradient-to-br from-primary-500 to-teal-600 flex items-center justify-center shrink-0 shadow-cta">
                  <chip.icon className="w-4.5 h-4.5 text-white" />
                </span>
                <span>
                  <span className="block text-[13px] font-bold text-slate-900 leading-tight">{chip.title}</span>
                  <span className="block text-[11px] text-slate-500 leading-tight mt-0.5">{chip.sub}</span>
                </span>
              </div>
            ))}
          </div>

          {/* CTAs — only rendered when the admin configures them */}
          {(hero.primaryCta || hero.secondaryCta) && (
            <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
              {hero.primaryCta && (
                <a
                  href={hero.primaryCta.link}
                  className="btn-primary inline-flex items-center gap-2 px-7 py-3 min-h-[44px] rounded-xl text-[12px] font-black uppercase tracking-widest active:scale-95"
                >
                  {hero.primaryCta.text}
                  <ArrowRight className="w-4 h-4" />
                </a>
              )}
              {hero.secondaryCta && (
                <a
                  href={hero.secondaryCta.link}
                  className="inline-flex items-center gap-2 px-7 py-3 min-h-[44px] rounded-xl bg-white/85 border border-slate-900/[0.12] shadow-[0_2px_10px_-4px_rgba(15,23,42,0.15)] text-slate-800 text-[12px] font-black uppercase tracking-widest hover:border-primary-400 hover:text-primary-700 transition-all active:scale-95"
                >
                  {hero.secondaryCta.text}
                </a>
              )}
            </div>
          )}

        </div>

      </div>
    </div>
  );
}
