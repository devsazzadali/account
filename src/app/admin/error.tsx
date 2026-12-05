"use client";

import { useEffect } from "react";

// Segment boundary for the admin shell (WS3 R-2): a failing admin page
// degrades inside the shell instead of tearing the whole app down to
// the root boundary. Visual language matches src/app/error.tsx.
export default function AdminError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[admin-error-boundary]", error);
  }, [error]);

  return (
    <main className="min-h-[60vh] flex items-center justify-center px-4 py-16">
      <div className="text-center max-w-md">
        <h1 className="text-2xl font-display font-bold text-slate-900">
          This admin page failed to load
        </h1>
        <p className="mt-3 text-sm text-slate-500 leading-relaxed">
          Your data is unchanged — nothing was saved or sent. Try again in a
          moment.
        </p>
        {error?.digest ? (
          <p className="mt-2 text-xs text-slate-400">Reference: {error.digest}</p>
        ) : null}
        <div className="mt-7">
          <button
            onClick={() => reset()}
            className="btn-primary h-11 px-6 rounded-xl inline-flex items-center text-[11px] font-bold uppercase tracking-widest"
          >
            Try again
          </button>
        </div>
      </div>
    </main>
  );
}
