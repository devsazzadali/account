"use client";

import { useEffect } from "react";
import Link from "next/link";

// Branded error boundary — replaces the Next default crash screen.
// The error is logged and its digest surfaced (WS3 R-1) so a visitor's
// report can be correlated with server logs.
export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error("[error-boundary]", error);
  }, [error]);
  return (
    <main className="min-h-[70vh] flex items-center justify-center px-4 py-16 bg-gradient-to-b from-primary-50/60 via-white to-white">
      <div className="text-center max-w-md">
        <div className="font-display text-[64px] leading-none font-black bg-gradient-to-r from-primary-600 to-teal-500 bg-clip-text text-transparent select-none">
          Oops
        </div>
        <h1 className="mt-2 text-2xl font-display font-bold text-slate-900">
          Something went wrong
        </h1>
        <p className="mt-3 text-sm text-slate-500 leading-relaxed">
          A temporary problem stopped this page from loading. Your orders and
          wallet are safe — try again in a moment.
        </p>
        {error?.digest ? (
          <p className="mt-2 text-xs text-slate-400">Reference: {error.digest}</p>
        ) : null}
        <div className="mt-7 flex items-center justify-center gap-3">
          <button
            onClick={() => reset()}
            className="btn-primary h-11 px-6 rounded-xl inline-flex items-center text-[11px] font-bold uppercase tracking-widest"
          >
            Try again
          </button>
          <Link
            href="/"
            className="btn-secondary h-11 px-6 rounded-xl inline-flex items-center text-[11px] font-bold uppercase tracking-widest"
          >
            Back to store
          </Link>
        </div>
      </div>
    </main>
  );
}
