"use client";

// AccountStoreOne — store profile sidebar.
// Every number here comes from /api/store/stats (real aggregates over the
// reviews / orders / disputes tables). The previous version rendered a
// hard-coded fictional seller ("TitanGames_Global", 45,290 reviews) —
// replaced as part of the completion build: no fake numbers anywhere.

import { MessageCircle, ThumbsUp, Crown, ShieldCheck, Star } from "lucide-react";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { auth } from "../lib/auth-client";
import { fetchStoreStats } from "../lib/store-stats-client";

interface StoreStats {
  store_name: string;
  description: string;
  store_logo_url: string | null;
  total_reviews: number;
  average_rating: number | null;
  positive_pct: number | null;
  completed_orders: number;
  completion_rate_90d: number | null;
  dispute_rate_90d: number | null;
}

export function Sidebar({
  aboutEnabled = true,
  aboutTitle = "About the store",
  band = false,
}: {
  aboutEnabled?: boolean;
  aboutTitle?: string;
  /** Band layout (premium mint home): the three cards lay out as a
   *  full-width row under the catalog instead of a 280px rail. */
  band?: boolean;
} = {}) {
  const [stats, setStats] = useState<StoreStats | null>(null);
  const router = useRouter();

  // F-13: "Contact Store" opens the Communication Desk. Signed-in users
  // go straight to their support thread; signed-out visitors go to login
  // with a next= that returns them to the desk afterwards.
  const handleContactStore = async () => {
    const desk = "/dashboard?tab=messages";
    const { data: { session } } = await auth.getSession();
    if (session?.user) router.push(desk);
    else router.push(`/login?next=${encodeURIComponent(desk)}`);
  };

  useEffect(() => {
    fetchStoreStats()
      .then((j) => setStats((j?.stats as StoreStats) || null))
      .catch(() => setStats(null));
  }, []);

  if (!stats) {
    return (
      <div className={band ? "w-full grid gap-6 md:grid-cols-3" : "w-full md:w-[280px] shrink-0 space-y-6"} aria-hidden>
        <div className="bg-white rounded-[1.75rem] p-6 border border-slate-900/[0.07] shadow-card space-y-5">
          <div className="skeleton w-24 h-24 rounded-full mx-auto"></div>
          <div className="skeleton h-5 w-3/4 rounded-lg mx-auto"></div>
          <div className="skeleton h-11 w-full rounded-xl"></div>
          <div className="space-y-3 pt-1">
            <div className="skeleton h-4 w-full rounded-md"></div>
            <div className="skeleton h-4 w-5/6 rounded-md"></div>
            <div className="skeleton h-4 w-4/6 rounded-md"></div>
          </div>
        </div>
        <div className="bg-white rounded-[1.75rem] p-6 border border-slate-900/[0.07] shadow-card space-y-3">
          <div className="skeleton h-4 w-1/2 rounded-md"></div>
          <div className="skeleton h-4 w-full rounded-md"></div>
          <div className="skeleton h-4 w-2/3 rounded-md"></div>
        </div>
      </div>
    );
  }

  return (
    <div className={band ? "grid gap-6 md:grid-cols-3 w-full items-stretch" : "space-y-6 w-full md:w-[280px] shrink-0"}>
      {/* Store Profile Card */}
      <div className="bg-white rounded-[1.75rem] p-6 border border-slate-900/[0.07] relative overflow-hidden group shadow-card h-full">
        <div className="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-primary-500 via-emerald-400 to-teal-400 opacity-70 group-hover:opacity-100 transition-opacity duration-500"></div>
        <div className="flex flex-col items-center mb-6">
          <div className="w-24 h-24 rounded-full overflow-hidden border-2 border-primary-100 mb-3 relative group-hover:border-primary-300 transition-colors duration-300 shadow-card ring-4 ring-primary-50">
            {stats.store_logo_url ? (
              <img src={stats.store_logo_url} alt={stats.store_name} className="w-full h-full object-cover" />
            ) : (
              <div className="absolute inset-0 bg-gradient-to-br from-slate-50 to-slate-200 flex items-center justify-center text-slate-800 font-bold">
                <div className="flex flex-col items-center">
                  <Crown className="w-10 h-10 text-primary-600 mb-1 group-hover:scale-110 transition-transform duration-300" />
                  <span className="text-[10px] tracking-wider uppercase text-primary-700">StoreOne</span>
                </div>
              </div>
            )}
          </div>
          <h2 className="font-display font-bold text-xl text-slate-900 tracking-tight">{stats.store_name}</h2>
          <div className="flex items-center gap-1.5 mt-2 text-primary-600">
            <ShieldCheck className="w-4 h-4" />
            <span className="text-[10px] font-black uppercase tracking-widest">Verified Store</span>
          </div>
        </div>

        <button
          type="button"
          onClick={handleContactStore}
          className="btn-primary w-full font-medium py-3 min-h-[44px] rounded-xl flex items-center justify-center gap-2 mb-6"
        >
          <MessageCircle className="w-4 h-4" />
          Contact Store
        </button>

        <div className="space-y-4 text-sm">
          <div className="flex justify-between items-center">
            <span className="text-slate-500">Completed orders</span>
            <span className="text-slate-900 font-semibold tabular-nums">{stats.completed_orders}</span>
          </div>
          <div className="flex justify-between items-baseline">
            {/* Z2U parity: completion % — the figure Z2U's shop
                header leads with — over the same 90-day window as
                the dispute rate below it. */}
            <span className="text-slate-500">
              Completion rate
              <span className="block text-[10px] text-slate-400 uppercase tracking-wider mt-0.5">last 90 days</span>
            </span>
            <span className="text-slate-900 font-semibold tabular-nums">
              {stats.completion_rate_90d === null || stats.completion_rate_90d === undefined ? "—" : `${stats.completion_rate_90d}%`}
            </span>
          </div>
          <div className="flex justify-between items-baseline">
            {/* The "(last 90 days)" qualifier used to dangle on its own
                line under this row, breaking the stat rhythm — it now
                rides quietly under the label it belongs to. */}
            <span className="text-slate-500">
              Dispute rate
              <span className="block text-[10px] text-slate-400 uppercase tracking-wider mt-0.5">last 90 days</span>
            </span>
            <span className="text-slate-900 font-semibold tabular-nums">
              {stats.dispute_rate_90d === null ? "—" : `${stats.dispute_rate_90d}%`}
            </span>
          </div>

          <div className="h-px bg-slate-100 my-3"></div>

          <div className="flex justify-between items-center gap-3">
            <span className="text-slate-500">Total reviews</span>
            <span className="text-primary-600 font-semibold tabular-nums bg-primary-50 px-2 py-0.5 rounded-md border border-primary-100 whitespace-nowrap shrink-0">{stats.total_reviews}</span>
          </div>
          <div className="flex justify-between items-center">
            <span className="text-slate-500">Average rating</span>
            <div className="flex items-center gap-1.5 text-slate-900">
              <Star className="w-3.5 h-3.5 text-yellow-500 fill-current" />
              <span className="font-semibold tabular-nums">{stats.average_rating === null ? "—" : stats.average_rating.toFixed(1)}</span>
            </div>
          </div>
          <div className="flex justify-between items-center">
            <span className="text-slate-500">Positive reviews</span>
            <div className="flex items-center gap-1.5 text-primary-600">
              <ThumbsUp className="w-3.5 h-3.5 fill-current" />
              <span className="font-semibold tabular-nums">{stats.positive_pct === null ? "—" : `${stats.positive_pct}%`}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Description Card — the "About the store" homepage block (CMS) */}
      {aboutEnabled && (
        <div className="bg-white rounded-[1.75rem] p-6 border border-slate-900/[0.07] shadow-card h-full">
          <h3 className="font-display font-semibold text-slate-900 mb-4 border-b border-slate-100 pb-3 flex items-center gap-2">
            {aboutTitle}
          </h3>
          <p className="text-sm text-slate-600 leading-relaxed break-words font-light">
            {stats.description}
          </p>
        </div>
      )}

      {/* Buyer protection card */}
      <div className="bg-white rounded-[1.75rem] p-6 border border-slate-900/[0.07] shadow-card h-full">
        <h3 className="font-display font-semibold text-slate-900 mb-4 border-b border-slate-100 pb-3 flex items-center gap-2">
          Buyer Protection
        </h3>
        <div className="flex items-center gap-3 bg-slate-50 rounded-xl p-3 border border-slate-100 shadow-sm">
          <div className="bg-primary-50 p-2 rounded-lg border border-primary-100">
            <ShieldCheck className="w-6 h-6 text-primary-600" />
          </div>
          <div>
            <div className="text-sm font-medium text-slate-900">Escrow-held payments</div>
            <div className="text-xs text-primary-600 font-bold uppercase tracking-wider">Released 3 days after delivery</div>
          </div>
        </div>
      </div>
    </div>
  );
}
