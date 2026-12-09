"use client";

import React from "react";
import { PackageSearch, ShieldCheck, Truck, CheckCircle2, Clock } from "lucide-react";

interface TrackedOrder {
  order_number: string;
  product_title: string;
  quantity: number;
  delivered_quantity: number;
  total: string;
  status: string;
  payment_status: string;
  escrow_state: string;
  created_at: string;
  paid_at: string | null;
  delivered_at: string | null;
}

function fmtDate(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  return d.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function TrackOrderForm() {
  const [code, setCode] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [order, setOrder] = React.useState<TrackedOrder | null>(null);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setOrder(null);
    try {
      const res = await fetch("/api/track", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, email }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(j?.error || "Something went wrong — please try again.");
      } else {
        setOrder(j.order as TrackedOrder);
      }
    } catch {
      setError("Something went wrong — please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-8">
      <form
        onSubmit={onSubmit}
        className="bg-white rounded-[1.75rem] border border-slate-900/[0.07] shadow-card p-6 sm:p-8 space-y-4"
      >
        <div>
          <label htmlFor="track-code" className="block text-[11px] font-bold uppercase tracking-widest text-slate-500 mb-2">
            Order number
          </label>
          <input
            id="track-code"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="AS-1A2B3C4D"
            autoComplete="off"
            className="field w-full rounded-xl px-4 py-3 min-h-[48px] text-sm font-semibold text-slate-800"
            required
          />
        </div>
        <div>
          <label htmlFor="track-email" className="block text-[11px] font-bold uppercase tracking-widest text-slate-500 mb-2">
            Email used at checkout
          </label>
          <input
            id="track-email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="Your email address"
            autoComplete="email"
            className="field w-full rounded-xl px-4 py-3 min-h-[48px] text-sm font-semibold text-slate-800"
            required
          />
        </div>
        <button
          type="submit"
          disabled={busy}
          className="btn-primary w-full py-3.5 rounded-xl text-xs font-bold uppercase tracking-widest disabled:opacity-60"
        >
          {busy ? "Checking…" : "Track Order"}
        </button>
        {error && (
          <p role="alert" className="text-sm font-semibold text-red-600 bg-red-50 border border-red-100 rounded-xl px-4 py-3">
            {error}
          </p>
        )}
      </form>

      {order && (
        <div className="mt-6 bg-white rounded-[1.75rem] border border-slate-900/[0.07] shadow-card p-6 sm:p-8">
          <div className="flex items-start justify-between gap-4 mb-5">
            <div>
              <div className="text-[10px] font-bold uppercase tracking-widest text-slate-400">Order</div>
              <div className="text-lg font-black text-slate-900">#{order.order_number}</div>
              <div className="text-sm font-semibold text-slate-600 mt-0.5">{order.product_title}</div>
            </div>
            <div className="text-right">
              <div className="text-[10px] font-bold uppercase tracking-widest text-slate-400">Total</div>
              <div className="text-lg font-black text-slate-900">${order.total}</div>
              <div className="text-xs font-semibold text-slate-500">
                {order.delivered_quantity} of {order.quantity} delivered
              </div>
            </div>
          </div>

          <div className="space-y-3 text-sm">
            <div className="flex items-center gap-3">
              <Clock size={16} className="text-slate-400 shrink-0" />
              <span className="text-slate-500 w-28 shrink-0">Placed</span>
              <span className="font-semibold text-slate-800">{fmtDate(order.created_at)}</span>
            </div>
            <div className="flex items-center gap-3">
              <ShieldCheck size={16} className="text-slate-400 shrink-0" />
              <span className="text-slate-500 w-28 shrink-0">Payment</span>
              <span className="font-semibold text-slate-800">
                {order.payment_status === "paid"
                  ? `Paid — ${fmtDate(order.paid_at)}`
                  : order.payment_status === "refunded"
                    ? "Refunded to your wallet"
                    : "Awaiting payment"}
              </span>
            </div>
            <div className="flex items-center gap-3">
              <Truck size={16} className="text-slate-400 shrink-0" />
              <span className="text-slate-500 w-28 shrink-0">Status</span>
              <span className="font-semibold text-slate-800">{order.status}</span>
            </div>
            {order.delivered_at && (
              <div className="flex items-center gap-3">
                <CheckCircle2 size={16} className="text-emerald-500 shrink-0" />
                <span className="text-slate-500 w-28 shrink-0">Delivered</span>
                <span className="font-semibold text-slate-800">{fmtDate(order.delivered_at)}</span>
              </div>
            )}
            {order.escrow_state === "in_escrow" && (
              <p className="flex items-start gap-2 text-xs font-semibold text-primary-700 bg-primary-50 border border-primary-100 rounded-xl px-3 py-2.5">
                <PackageSearch size={14} className="mt-0.5 shrink-0" />
                Your payment is held in escrow — it is released to the store 3 days after
                delivery, or sooner when you confirm receipt on your order page.
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
