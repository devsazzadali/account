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
  return (
    <div className={`rounded-[1.75rem] border border-slate-900/[0.07] bg-white p-4 shadow-card ${className}`} aria-hidden>
      <div className="skeleton aspect-[4/3] w-full rounded-2xl" />
      <div className="skeleton mt-4 h-4 w-3/4 rounded-md" />
      <div className="skeleton mt-2 h-4 w-1/2 rounded-md" />
      <div className="mt-4 flex items-center justify-between">
        <div className="skeleton h-6 w-16 rounded-md" />
        <div className="skeleton h-10 w-24 rounded-xl" />
      </div>
    </div>
  );
}
