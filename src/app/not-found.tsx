import Link from "next/link";

// Branded 404 — replaces the Next default so a wrong link still lands on a
// page that looks and feels like the store.
export default function NotFound() {
  return (
    <main className="min-h-[70vh] flex items-center justify-center px-4 py-16 bg-gradient-to-b from-primary-50/60 via-white to-white">
      <div className="text-center max-w-md">
        <div className="font-display text-[88px] leading-none font-black bg-gradient-to-r from-primary-600 to-teal-500 bg-clip-text text-transparent select-none">
          404
        </div>
        <h1 className="mt-2 text-2xl font-display font-bold text-slate-900">
          This page could not be found
        </h1>
        <p className="mt-3 text-sm text-slate-500 leading-relaxed">
          The link may be old, or the product may have moved. Everything in the
          store is one tap away from the home page.
        </p>
        <div className="mt-7 flex items-center justify-center gap-3">
          <Link
            href="/"
            className="btn-primary h-11 px-6 rounded-xl inline-flex items-center text-[11px] font-bold uppercase tracking-widest"
          >
            Back to store
          </Link>
          <Link
            href="/buyer-protection"
            className="btn-secondary h-11 px-6 rounded-xl inline-flex items-center text-[11px] font-bold uppercase tracking-widest"
          >
            Buyer Protection
          </Link>
        </div>
      </div>
    </main>
  );
}
