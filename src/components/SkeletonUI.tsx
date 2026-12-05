"use client";

import React from "react";

// ── Page-level Loader ──────────────────────────────────────────
export function PageLoader({ label = "Loading..." }: { label?: string }) {
  return (
    <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center gap-4">
      <div className="relative">
        <div className="w-12 h-12 border-4 border-primary-100 border-t-primary-600 rounded-full animate-spin" />
        <div className="absolute inset-0 flex items-center justify-center">
          <div className="w-4 h-4 bg-primary-600 rounded-full opacity-30 animate-pulse" />
        </div>
      </div>
      <p className="text-[10px] font-black text-slate-400 uppercase tracking-[0.25em]">{label}</p>
    </div>
  );
}

// ── Shimmer building blocks (aso_premium2) ─────────────────────
// The .skeleton class (globals.css) sweeps a light band across a
// soft tint — use these anywhere a surface loads asynchronously so
// every loading state shares one premium treatment.
export function SkeletonBlock({ className = "" }: { className?: string }) {
  return <div className={`skeleton ${className}`} aria-hidden />;
}

export function SkeletonCard({ className = "" }: { className?: string }) {
  // Matches the live product-card template (redesign 2026-12-05):
  // square cover, two title lines, one price row — same silhouette so
  // the grid never jumps when real cards land.
  return (
    <div className={`overflow-hidden rounded-card border border-slate-900/[0.06] bg-white shadow-card ${className}`} aria-hidden>
      <div className="skeleton aspect-square w-full" />
      <div className="p-3 sm:p-3.5">
        <div className="skeleton h-4 w-11/12 rounded-md" />
        <div className="skeleton mt-2 h-4 w-2/3 rounded-md" />
        <div className="mt-3 flex items-center justify-between">
          <div className="skeleton h-5 w-14 rounded-md" />
          <div className="skeleton h-3 w-10 rounded-md" />
        </div>
      </div>
    </div>
  );
}
