"use client";

import React from "react";
import { ShieldCheck, Star, Zap, TrendingUp, Award, BadgeCheck, AlertTriangle, Clock } from "lucide-react";
import { motion } from "framer-motion";
import { deliveryInfo } from "../lib/fulfilment";
import { fetchStoreStats } from "../lib/store-stats-client";

// ── Store Trust Card ───────────────────────────────────────────
// Real aggregates from /api/store/stats only. (The previous version
// shipped hard-coded fiction: a fake seller name with 11,240 sales and a
// 98.4% success rate.)
//
// Problem hunt M10 (2026-12-09): the card used to render "—" for every
// figure in the server HTML because the stats arrived only via a
// client-side fetch after hydration. The product page now computes
// the same block server-side (src/lib/store-stats.ts) and passes it
// as `initialStats`, so the first render — and the SSR HTML — carries
// the real numbers; the browser fetch below still refreshes them.
export function SellerTrustCard({ initialStats }: { initialStats?: any } = {}) {
  const [stats, setStats] = React.useState<any>(initialStats ?? null);
  React.useEffect(() => {
    fetchStoreStats().then((j) => { if (j?.stats) setStats(j.stats); }).catch(() => {});
  }, []);

  const name = stats?.store_name || "Account Store One";
  const rating: number | null = stats?.average_rating ?? null;
  const ratingPct = rating !== null ? Math.round((rating / 5) * 100) : null;

  return (
    <div className="bg-white rounded-[2rem] border border-slate-200 p-6 shadow-sm">
      <div className="flex items-center justify-between mb-5">
        <div className="flex items-center gap-3">
          <div className="relative w-14 h-14 rounded-2xl bg-primary-600 p-[2px] shadow-lg">
            <div className="w-full h-full rounded-[14px] bg-white flex items-center justify-center overflow-hidden">
              <span className="text-lg font-black text-primary-700">AS</span>
            </div>
            <div className="absolute -bottom-1 -right-1 w-5 h-5 bg-primary-600 rounded-lg border-2 border-white flex items-center justify-center">
              <BadgeCheck size={11} className="text-white" />
            </div>
          </div>
          <div>
            <div className="flex items-center gap-1.5">
              <h4 className="text-sm font-black text-slate-900">{name}</h4>
              <BadgeCheck size={15} className="text-primary-600" />
            </div>
            <span className="inline-block bg-primary-600 text-white text-[8px] font-black uppercase tracking-widest px-2.5 py-0.5 rounded-full">
              Verified Store
            </span>
          </div>
        </div>
        <div className="text-right">
          <div className="text-2xl font-black text-slate-900">{rating !== null ? rating.toFixed(1) : "—"}</div>
          <div className="text-[9px] font-bold text-slate-400 uppercase tracking-widest">Avg. Rating</div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        {/* Z2U parity: the pair Z2U's shop header leads with —
            completion % and dispute rate, both over the last 90
            days, computed from real orders by /api/store/stats. */}
        <StatPill icon={<BadgeCheck size={13} />} label="Completion 90d" value={stats?.completion_rate_90d === null || stats?.completion_rate_90d === undefined ? "—" : `${stats.completion_rate_90d}%`} color="emerald" />
        <StatPill icon={<AlertTriangle size={13} />} label="Disputes 90d" value={stats?.dispute_rate_90d === null || stats?.dispute_rate_90d === undefined ? "—" : `${stats.dispute_rate_90d}%`} color="slate" />
        <StatPill icon={<TrendingUp size={13} />} label="Orders Done" value={stats ? String(stats.completed_orders ?? 0) : "—"} color="blue" />
        <StatPill icon={<Star size={13} />} label="Reviews" value={stats ? String(stats.total_reviews ?? 0) : "—"} color="emerald" />
      </div>

      {ratingPct !== null && (
        <div className="mt-4 space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[9px] font-black text-slate-400 uppercase tracking-widest flex items-center gap-1">
              <Award size={11} /> Buyer Rating
            </span>
            <span className="text-[9px] font-black text-primary-600">{rating !== null ? rating.toFixed(1) : "—"} / 5</span>
          </div>
          <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
            <motion.div
              initial={{ width: 0 }}
              animate={{ width: `${ratingPct}%` }}
              transition={{ duration: 1.2, ease: "easeOut" }}
              className="h-full bg-gradient-to-r from-primary-500 to-emerald-500 rounded-full"
            />
          </div>
        </div>
      )}
    </div>
  );
}

function StatPill({ icon, label, value, color }: { icon: React.ReactNode, label: string, value: string, color: string }) {
  const colors: Record<string, string> = {
    blue: "bg-blue-50 text-blue-600 border-blue-100",
    emerald: "bg-emerald-50 text-emerald-600 border-emerald-100",
    red: "bg-red-50 text-red-600 border-red-100",
    slate: "bg-slate-50 text-slate-600 border-slate-100",
  };
  return (
    <div className={`flex flex-col items-center p-3 rounded-2xl border ${colors[color]} text-center`}>
      <div className="mb-1">{icon}</div>
      <div className="text-sm font-black">{value}</div>
      <div className="text-[8px] font-bold uppercase tracking-widest opacity-60 mt-0.5">{label}</div>
    </div>
  );
}

// ── Stock Intelligence UI ──────────────────────────────────────
interface StockProps {
  stock: number;
  totalCapacity?: number;
}

export function StockIntelligence({ stock, totalCapacity = 100 }: StockProps) {
  // Zero stock is its own state: the urgency banner ("Almost Sold Out /
  // buy now before it's gone") must never render for an item that
  // cannot be bought at all — the page shows the OUT OF STOCK state.
  if (stock <= 0) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 space-y-2">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <AlertTriangle size={15} className="text-slate-500" />
            <span className="text-[10px] font-black uppercase tracking-widest text-slate-500">Out of Stock</span>
          </div>
          <span className="text-sm font-black text-slate-500">0 left</span>
        </div>
        <div className="h-2 bg-white/60 rounded-full overflow-hidden">
          <div className="h-full bg-slate-300 rounded-full" style={{ width: "0%" }} />
        </div>
        <p className="text-[9px] font-bold text-slate-400">This item is currently unavailable — please check back later.</p>
      </div>
    );
  }

  const pct = Math.min((stock / totalCapacity) * 100, 100);
  const isLow = stock <= 5;
  const isCritical = stock <= 2;

  const color = isCritical
    ? { bar: "bg-red-500", text: "text-red-600", bg: "bg-red-50", border: "border-red-200" }
    : isLow
    ? { bar: "bg-amber-500", text: "text-amber-600", bg: "bg-amber-50", border: "border-amber-200" }
    : { bar: "bg-primary-500", text: "text-primary-600", bg: "bg-primary-50", border: "border-primary-200" };

  return (
    <div className={`rounded-2xl border ${color.border} ${color.bg} p-4 space-y-2`}>
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          {isCritical ? (
            <AlertTriangle size={15} className={color.text} />
          ) : (
            <Zap size={15} className={color.text} />
          )}
          <span className={`text-[10px] font-black uppercase tracking-widest ${color.text}`}>
            {isCritical ? "Almost Sold Out!" : isLow ? "Low Stock Warning" : "In Stock"}
          </span>
        </div>
        <span className={`text-sm font-black ${color.text}`}>{`${stock} left`}</span>
      </div>
      <div className="h-2 bg-white/60 rounded-full overflow-hidden">
        <motion.div
          initial={{ width: 0 }}
          animate={{ width: `${pct}%` }}
          transition={{ duration: 0.8, ease: "easeOut" }}
          className={`h-full ${color.bar} rounded-full`}
        />
      </div>
      {isLow && (
        <p className={`text-[9px] font-bold ${color.text} opacity-70`}>
          {isCritical ? "Buy now before it's gone — last few units remaining!" : `Hurry! Only ${stock} units available at this price.`}
        </p>
      )}
    </div>
  );
}

// ── Delivery Timeline ──────────────────────────────────────────
// F-27: the steps derive from the product's real fulfilmentType —
// a manual product's timeline never promises auto assignment.
export function DeliveryTimeline({ fulfilmentType }: { fulfilmentType?: string | null } = {}) {
  const info = deliveryInfo(fulfilmentType);
  const midIcon = info.type === "instant" ? <Zap size={16} /> : <Clock size={16} />;
  const steps = [
    { icon: <ShieldCheck size={16} />, label: info.steps[0].label, sub: info.steps[0].sub },
    { icon: midIcon,                   label: info.steps[1].label, sub: info.steps[1].sub },
    { icon: <BadgeCheck size={16} />,  label: info.steps[2].label, sub: info.steps[2].sub },
  ];

  return (
    <div className="bg-white rounded-[2rem] border border-slate-200 p-6 shadow-sm">
      <div className="flex items-center gap-2 mb-5">
        <Zap size={16} className="text-primary-600 fill-current" />
        <h4 className="text-xs font-black text-slate-900 uppercase tracking-widest">Delivery Timeline</h4>
      </div>
      <div className="flex items-center justify-between relative">
        {/* Connecting line */}
        <div className="absolute top-5 left-[10%] right-[10%] h-0.5 bg-gradient-to-r from-primary-200 via-primary-400 to-primary-200" />
        {steps.map((step, i) => (
          <div key={i} className="flex flex-col items-center gap-2 z-10">
            <motion.div
              initial={{ scale: 0 }}
              animate={{ scale: 1 }}
              transition={{ delay: i * 0.15 }}
              className="w-10 h-10 rounded-2xl bg-primary-600 text-white flex items-center justify-center shadow-lg shadow-primary-500/20"
            >
              {step.icon}
            </motion.div>
            <div className="text-center">
              <p className="text-[9px] font-black text-slate-900 uppercase tracking-wider">{step.label}</p>
              <p className="text-[8px] font-bold text-primary-600">{step.sub}</p>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ── Trust Badges Row ───────────────────────────────────────────
export function TrustBadges({ fulfilmentType, stock }: { fulfilmentType?: string | null; stock?: number | null } = {}) {
  const info = deliveryInfo(fulfilmentType);
  const badges = [
    { icon: <ShieldCheck size={16} />, label: "Escrow Protected" },
    { icon: info.type === "instant" ? <Zap size={16} /> : <Clock size={16} />, label: info.label },
    // WS7-10: "Verified Stock" is a claim about availability — it is
    // only shown when the product actually has stock.
    ...(stock === undefined || stock === null || stock > 0
      ? [{ icon: <Award size={16} />, label: "Verified Stock" }]
      : []),
    { icon: <Star size={16} />,        label: "Rated by Buyers" },
  ];
  return (
    <div className="grid grid-cols-2 gap-3">
      {badges.map((b, i) => (
        <div key={i} className="flex items-center gap-2.5 p-3 bg-slate-50 rounded-2xl border border-slate-100">
          <div className="text-primary-600">{b.icon}</div>
          <span className="text-[10px] font-black text-slate-700 uppercase tracking-wider">{b.label}</span>
        </div>
      ))}
    </div>
  );
}
