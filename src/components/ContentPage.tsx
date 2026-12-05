// AccountStoreOne — shared shell for the store's content/policy pages.
// Server component (no client JS): brand colors, one readable column,
// sections rendered from data so every page stays consistent.

import Link from "next/link";
import { ShieldCheck } from "lucide-react";

export interface ContentSection {
  heading: string;
  body: string[];
}

export function ContentPage({
  title,
  intro,
  sections,
  updated,
}: {
  title: string;
  intro: string;
  sections: ContentSection[];
  updated?: string;
}) {
  return (
    <div className="min-h-screen font-sans">
      {/* Premium-mint hero (WS12-F1/F3): the same light mint system as
          the storefront — the old dark hero band is retired on every
          content page that shares this shell. */}
      <div className="relative overflow-hidden bg-[linear-gradient(180deg,#eafaf1_0%,#f2faf5_70%,#f7faf8_100%)] border-b border-slate-900/[0.07]">
        <div className="absolute top-[-40%] right-[-10%] w-[45%] h-[180%] bg-primary-500/10 blur-[100px] rounded-full pointer-events-none"></div>
        <div className="max-w-3xl mx-auto px-4 py-14 relative">
          <div className="flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.25em] text-primary-700 mb-4">
            <ShieldCheck size={13} className="text-primary-600" /> Account Store One
          </div>
          <h1 className="text-4xl font-display font-bold tracking-tight text-slate-900">{title}</h1>
          <p className="text-slate-500 text-sm leading-relaxed mt-4 max-w-2xl">{intro}</p>
          {updated && <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400 mt-5">Last updated: {updated}</p>}
        </div>
      </div>
      <div className="max-w-3xl mx-auto px-4 py-12 space-y-10">
        {sections.map((s) => (
          <section key={s.heading}>
            <h2 className="text-lg font-black text-slate-900 tracking-tight mb-3 flex items-center gap-3">
              <span className="w-1.5 h-5 rounded-full bg-primary-500" /> {s.heading}
            </h2>
            {s.body.map((para, i) => (
              <p key={i} className="text-sm text-slate-600 leading-relaxed mb-3">{para}</p>
            ))}
          </section>
        ))}
        <div className="border-t border-slate-200 pt-8 flex flex-wrap gap-x-8 gap-y-2 text-[11px] font-black uppercase tracking-widest text-slate-400">
          <Link href="/about" className="hover:text-primary-700 transition-colors">About</Link>
          <Link href="/faq" className="hover:text-primary-700 transition-colors">FAQ</Link>
          <Link href="/terms" className="hover:text-primary-700 transition-colors">Terms</Link>
          <Link href="/privacy" className="hover:text-primary-700 transition-colors">Privacy</Link>
          <Link href="/buyer-protection" className="hover:text-primary-700 transition-colors">Buyer Protection</Link>
        </div>
      </div>
    </div>
  );
}
