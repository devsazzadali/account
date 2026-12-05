"use client";

// AccountStoreOne — customer order page.
// Honesty rules (completion build):
//  - The status badge is driven by payment_status: an unpaid order says
//    "Awaiting Payment" — never "Payment Verified".
//  - The Credential Vault renders ONLY the real credential_* fields the
//    server wrote at delivery. There are no placeholder credentials.
//  - Buyers can pay (from their store wallet — topped up by manual
//    transfer + verification), cancel, confirm receipt
//    and open a dispute from here; every action is a server-side state
//    transition via /api/orders/[id].

import React, { useEffect, useState, useCallback } from "react";
import { orderCode } from "../lib/order-ref";
import { useParams } from "next/navigation";
import Link from "next/link";
import {
  ShieldCheck, CheckCircle, Clock, Package, Eye, EyeOff,
  Copy, Check, AlertTriangle, Lock, ArrowLeft, Loader2, Wallet, XCircle, Star
} from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { toast } from "react-hot-toast";
import { etaLine } from "../lib/fulfilment";
import { disputeDeadlineFor, disputeWindowClosed } from "../lib/order-windows";
import { PageLoader } from "../components/SkeletonUI";
import { TotpVault } from "../components/TotpVault";
import { ProductImage } from "../components/ProductImage";

interface Order {
  id: string;
  status: string;
  payment_status: string;
  escrow_state: string;
  escrow_hold_until: string | null;
  payment_method: string | null;
  total_price: number;
  service_fee?: number | string;
  quantity: number;
  delivered_quantity?: number;
  intake_data?: Record<string, string> | null;
  created_at: string;
  delivered_at?: string | null;
  funds_released_at?: string | null;
  dispute?: { status?: string; prev_status?: string | null } | null;
  customer_email: string;
  products?: { title: string; image: string; fulfilment_type?: string; category?: string; delivery_eta_hours?: number | null } | null;
  credential_username?: string | null;
  credential_password?: string | null;
  credential_notes?: string | null;
  two_factor_secret?: string | null;
  recovery_email?: string | null;
  delivery_data?: { units?: DeliveredUnit[]; confirmed_at?: string | null } | null;
}

/** One account unit the store delivered from the order-desk Accounts
 *  Info form. The buyer sees the subset they need to use the account. */
interface DeliveredUnit {
  login_account?: string;
  login_password?: string;
  two_factor_code?: string;
  cookies?: string;
  bind_email?: string;
  additional_info?: string;
}

/** The buyer-facing progression (Z2U parity, 2026-12-05): the same
 *  five named stages Z2U shows — including "Wait for confirmed", the
 *  escrow window after delivery that the old 4-step timeline hid
 *  inside "Delivering". Step timestamps come from the order's own
 *  event trail (P1), so what the buyer sees is what actually
 *  happened, in order. */
const FLOW_STEPS = [
  { key: "new", label: "New Order" },
  { key: "preparing", label: "Preparing" },
  { key: "delivering", label: "Delivering" },
  { key: "wait", label: "Wait for Confirmed" },
  { key: "completed", label: "Completed" },
] as const;

type FlowKey = (typeof FLOW_STEPS)[number]["key"];

/** Live-ticking clock for the auto-confirm countdown. */
function useNow(stepMs = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), stepMs);
    return () => clearInterval(t);
  }, [stepMs]);
  return now;
}

/** "2d 04:31:08" / "04:31:08" — the remaining confirm window. */
function formatRemaining(ms: number): string {
  if (ms <= 0) return "any moment now";
  const s = Math.floor(ms / 1000);
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return d > 0 ? `${d}d ${pad(h)}:${pad(m)}:${pad(sec)}` : `${pad(h)}:${pad(m)}:${pad(sec)}`;
}

function paymentBadge(order: Order): { label: string; cls: string } {
  if (order.status === "Canceled") return { label: "Canceled", cls: "bg-slate-100 border-slate-200 text-slate-500" };
  if (order.status === "Refunded") return { label: "Refunded to Wallet", cls: "bg-violet-50 border-violet-200 text-violet-600" };
  if (order.status === "Disputed") return { label: "Under Dispute", cls: "bg-red-50 border-red-200 text-red-600" };
  switch (order.payment_status) {
    case "unpaid": return { label: "Awaiting Payment", cls: "bg-amber-50 border-amber-200 text-amber-600" };
    case "pending_verification": return { label: "Payment Being Confirmed", cls: "bg-blue-50 border-blue-200 text-blue-600" };
    case "paid": return { label: order.escrow_state === "completed" ? "Paid — Completed" : "Paid — Held in Escrow", cls: "bg-emerald-50 border-emerald-200 text-emerald-600" };
    case "refunded": return { label: "Refunded to Wallet", cls: "bg-violet-50 border-violet-200 text-violet-600" };
    default: return { label: order.status, cls: "bg-slate-50 border-slate-200 text-slate-500" };
  }
}

export function OrderPage() {
  const params = useParams();
  const orderId = Array.isArray(params.orderId) ? params.orderId[0] : params.orderId;
  const [order, setOrder] = useState<Order | null>(null);
  const [loading, setLoading] = useState(true);
  const [revealed, setRevealed] = useState(false);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [walletBalance, setWalletBalance] = useState<number | null>(null);
  const [disputeReason, setDisputeReason] = useState("");
  const [confirmingCancel, setConfirmingCancel] = useState(false);
  const [showDispute, setShowDispute] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  // 1-second tick for the auto-confirm countdown (Z2U parity).
  const nowMs = useNow(1000);
  // Intake field labels for the service summary (from the category's
  // public intake schema; falls back to humanised keys).
  const [intakeLabels, setIntakeLabels] = useState<Record<string, string>>({});

  const refresh = useCallback(async () => {
    if (!orderId) return;
    try {
      const res = await fetch(`/api/orders/${orderId}`, { credentials: "same-origin" });
      if (res.ok) {
        const json = await res.json();
        setOrder(json.order);
      }
    } catch { /* keep last state */ }
    setLoading(false);
  }, [orderId]);

  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, 8000);
    return () => clearInterval(timer);
  }, [refresh]);

  useEffect(() => {
    const cat = order?.products?.category;
    if (order?.intake_data && cat) {
      fetch(`/api/db/categories?name=eq.${encodeURIComponent(cat)}`)
        .then((r) => r.json())
        .then((j) => {
          const schema = j?.data?.[0]?.intake_schema;
          if (Array.isArray(schema)) {
            const map: Record<string, string> = {};
            for (const f of schema) if (f?.key) map[String(f.key)] = String(f.label || f.key);
            setIntakeLabels(map);
          }
        })
        .catch(() => {});
    }
  }, [order?.products?.category, !!order?.intake_data]);

  useEffect(() => {
    if (order?.payment_status === "unpaid") {
      fetch("/api/wallet").then((r) => r.json()).then((j) => setWalletBalance(Number(j.wallet?.balance ?? j.balance) || 0)).catch(() => {});
    }
  }, [order?.payment_status]);

  async function act(action: string, extra: Record<string, unknown> = {}) {
    setBusy(action);
    try {
      const res = await fetch(`/api/orders/${orderId}`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, ...extra }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Action failed");
      toast.success("Done");
      await refresh();
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setBusy(null);
    }
  }

  const copyToClipboard = (text: string, field: string) => {
    navigator.clipboard.writeText(text);
    setCopiedField(field);
    toast.success(`${field} copied!`);
    setTimeout(() => setCopiedField(null), 2000);
  };

  if (loading) return <PageLoader label="Loading Order..." />;
  if (!order) return <div className="p-8 text-center">Order not found.</div>;

  const badge = paymentBadge(order);
  const deliveredUnits: DeliveredUnit[] = Array.isArray(order.delivery_data?.units) ? order.delivery_data.units : [];
  const hasCredentials = !!order.credential_username || deliveredUnits.length > 0;
  const isPaid = order.payment_status === "paid";
  const canConfirm = isPaid && order.escrow_state === "in_escrow" && (order.status === "Delivering" || order.status === "Completed");
  // Z2U parity: the dispute window closes 72 hours after delivery —
  // the server enforces the same deadline (order-windows.ts).
  // Undelivered orders carry no deadline.
  const deliveredAtDate = order.delivered_at ? new Date(order.delivered_at) : null;
  const disputeDeadline = deliveredAtDate ? disputeDeadlineFor(deliveredAtDate) : null;
  const disputeClosed = disputeWindowClosed(deliveredAtDate);
  const canDispute = isPaid && ["PREPARING", "Delivering", "Completed"].includes(order.status) && !disputeClosed;
  const canCancel = order.payment_status === "unpaid" || order.payment_status === "pending_verification" || (isPaid && order.status === "PREPARING");
  // Fulfilment types: service orders + partial delivery state.
  const isService = order.products?.fulfilment_type === "service";
  const deliveredQty = order.delivered_quantity ?? 0;
  const isPartial = isPaid && deliveredQty > 0 && deliveredQty < order.quantity && ["PREPARING", "Delivering"].includes(order.status);
  // Buyer-visible ETA (video-gap #1): the promise (etaLine, from
  // fulfilment.ts), the expected-by moment (created_at + ETA — the same
  // window the admin "ETA passed" flag measures), and the overdue state
  // using the admin flag's exact conditions so both sides agree.
  const etaText = etaLine(order.products?.delivery_eta_hours);
  const expectedBy = etaText
    ? new Date(new Date(order.created_at).getTime() + Number(order.products?.delivery_eta_hours) * 3600_000)
    : null;
  const etaOverdue = isPaid && !order.delivered_at && expectedBy != null &&
    Date.now() > expectedBy.getTime() &&
    !["Completed", "Canceled", "Refunded"].includes(order.status);
  const etaPending = isPaid && !order.delivered_at && expectedBy != null && !etaOverdue &&
    !["Completed", "Canceled", "Refunded", "Disputed"].includes(order.status);
  const orderEvents: any[] = Array.isArray((order as any).events) ? (order as any).events : [];
  const partialConfirmed = orderEvents.some((e) => e.event === "partial_confirmed");
  // ── Z2U-style progression state (timestamps from the event trail) ──
  const hasDelivered = deliveredQty > 0 || !!order.delivered_at;
  const eventTime = (name: string): string | null => {
    const e = orderEvents.find((ev) => ev.event === name);
    return e?.created_at ?? null;
  };
  const flowTs: Record<FlowKey, string | null> = {
    new: eventTime("created") ?? order.created_at,
    preparing: eventTime("payment_verified") ?? eventTime("trading_started"),
    delivering: eventTime("delivered") ?? order.delivered_at ?? null,
    wait: eventTime("delivered") ?? order.delivered_at ?? null,
    completed: eventTime("completed") ?? order.funds_released_at ?? null,
  };
  const flowReached: Record<FlowKey, boolean> = {
    new: true,
    preparing: isPaid || ["PREPARING", "Delivering", "Completed", "Disputed"].includes(order.status),
    delivering: hasDelivered,
    wait: hasDelivered && ["Delivering", "Completed", "Disputed"].includes(order.status),
    completed: order.status === "Completed",
  };
  const flowActive: FlowKey | null =
    order.status === "Completed" ? null
    : order.status === "Delivering" && hasDelivered && order.escrow_state === "in_escrow" ? "wait"
    : order.status === "Delivering" ? "delivering"
    : order.status === "Disputed" ? (hasDelivered ? "wait" : "preparing")
    : order.status === "PREPARING" ? "preparing"
    : order.status === "New Order" ? "new"
    : null;
  const disputeOpen = order.status === "Disputed";
  // The live "Wait for confirmed" state: delivered, escrow still
  // held, no dispute — the buyer is on the clock (and so are we).
  const waitActive = flowActive === "wait" && !disputeOpen && order.escrow_state === "in_escrow";
  const holdUntilMs = order.escrow_hold_until ? new Date(order.escrow_hold_until).getTime() : null;
  const proofs: any[] = Array.isArray((order as any).proofs) ? (order as any).proofs : [];
  const intakeEntries = order.intake_data ? Object.entries(order.intake_data).filter(([, v]) => String(v).trim() !== "") : [];
  const humanizeKey = (k: string) => intakeLabels[k] || k.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

  return (
    <div className="min-h-screen font-sans pb-20">
      <div className="bg-white/85 backdrop-blur border-b border-slate-900/[0.07] px-4 py-4 sticky top-0 z-30 shadow-header">
        <div className="max-w-3xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-4">
            <Link href="/dashboard" aria-label="Back to my orders" className="p-2 min-w-[44px] min-h-[44px] flex items-center justify-center hover:bg-slate-100 rounded-xl transition-colors">
              <ArrowLeft size={20} className="text-slate-600" />
            </Link>
            <div>
              <h1 className="text-sm font-black text-slate-900 uppercase tracking-tight">Order Tracking</h1>
              <p className="text-[9px] font-bold text-slate-400 uppercase tracking-widest">#{orderCode(orderId)}</p>
            </div>
          </div>
          <div className={`flex items-center gap-2 px-3 py-1.5 rounded-xl border text-[10px] font-black uppercase tracking-widest ${badge.cls}`}>
            <ShieldCheck size={14} /> {badge.label}
          </div>
        </div>
      </div>

      <div className="max-w-3xl mx-auto px-4 py-8 space-y-6">
        {/* Product Card */}
        <div className="bg-white rounded-[2rem] border border-slate-900/[0.07] p-6 shadow-card flex items-center gap-5">
          <ProductImage src={order.products?.image} alt={order.products?.title || "Product"} className="w-16 h-16 rounded-2xl object-cover border border-slate-900/[0.06] ring-1 ring-slate-900/[0.04] shrink-0 shadow-card" />
          <div className="flex-1">
            <h2 className="text-sm font-black text-slate-900 leading-tight mb-1">{order.products?.title || "Product"}</h2>
            <div className="flex items-center gap-3 text-[10px] font-bold text-slate-400 uppercase tracking-widest">
              <span>Qty: {order.quantity}</span>
              <span>•</span>
              <span className="text-primary-600">${Number(order.total_price).toFixed(2)}</span>
              <span>•</span>
              <span>{new Date(order.created_at).toLocaleDateString()}</span>
            </div>
            {(order as any).variant_label && (
              <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mt-1">Option: {(order as any).variant_label}</p>
            )}
            {(order as any).coupon_code && (
              <p className="text-[10px] font-bold text-emerald-600 uppercase tracking-widest mt-1">
                Coupon {(order as any).coupon_code} · -${Number((order as any).discount_amount || 0).toFixed(2)}
              </p>
            )}
          </div>
        </div>

        {/* Delivery ETA (video-gap #1) — the promise the buyer was sold */}
        {etaText && order.payment_status !== "paid" && !["Canceled", "Refunded"].includes(order.status) && (
          <div className="bg-white rounded-[2rem] border border-slate-900/[0.07] p-6 shadow-card flex items-center gap-3">
            <Clock size={18} className="text-primary-600 shrink-0" />
            <p className="text-xs font-bold text-slate-600">{etaText}</p>
          </div>
        )}
        {etaPending && expectedBy && (
          <div className="bg-blue-50 border border-blue-200 rounded-[2rem] p-6 flex gap-4">
            <Clock size={22} className="text-blue-600 shrink-0 mt-0.5" />
            <div>
              <h4 className="text-xs font-black text-blue-900 mb-1">Delivery expected by {expectedBy.toLocaleString()}</h4>
              <p className="text-[11px] text-blue-700 leading-relaxed">{etaText}. This page updates on its own when your delivery lands.</p>
            </div>
          </div>
        )}
        {etaOverdue && expectedBy && (
          <div className="bg-red-50 border border-red-200 rounded-[2rem] p-6 flex gap-4">
            <AlertTriangle size={22} className="text-red-600 shrink-0 mt-0.5" />
            <div>
              <h4 className="text-xs font-black text-red-900 mb-1">Delivery is overdue — ETA passed</h4>
              <p className="text-[11px] text-red-700 leading-relaxed">
                Delivery was expected by {expectedBy.toLocaleString()} ({etaText?.replace("Delivery within ", "promised within ")}).
                Your payment stays protected in escrow — if the store still hasn't delivered, you can open a dispute from this page or contact support via the chat widget.
              </p>
            </div>
          </div>
        )}

        {/* Payment panel (unpaid) */}
        {order.payment_status === "unpaid" && order.status !== "Canceled" && (
          <div className="bg-white rounded-[2rem] border border-amber-200 p-6 shadow-sm space-y-4">
            <h3 className="text-xs font-black text-slate-900 uppercase tracking-widest flex items-center gap-2">
              <Clock size={14} className="text-amber-500" /> Complete your payment
            </h3>
            {/* Manual model (FIX-2/FIX-5): orders are paid from the
                store wallet only. An under-funded buyer is signposted
                to the manual top-up claim flow — no card/Stripe path
                is offered on buyer surfaces. */}
            {walletBalance !== null && walletBalance < Number(order.total_price) && (
              <div className="space-y-3">
                <p className="text-xs text-slate-500 font-medium leading-relaxed">
                  This order is paid from your store wallet. Your balance is ${walletBalance.toFixed(2)} — you need{" "}
                  <span className="font-black text-slate-900">${(Number(order.total_price) - walletBalance).toFixed(2)} more</span> to pay for this order.
                  Add money using any payment method shown on the wallet page and submit your claim — your balance is
                  credited once the store verifies the payment, then come back here to pay.
                </p>
                <Link
                  href={`/dashboard?tab=wallet&returnTo=${encodeURIComponent(`/order/${order.id}`)}`}
                  className="btn-primary inline-flex items-center justify-center gap-2 px-5 py-3 rounded-2xl text-[11px] font-black uppercase tracking-widest"
                >
                  <Wallet size={14} /> Add Balance
                </Link>
              </div>
            )}
            {walletBalance !== null && walletBalance >= Number(order.total_price) && (
              <button
                disabled={busy === "pay_wallet"}
                onClick={() => act("pay_wallet")}
                className="w-full py-3.5 bg-emerald-600 text-white rounded-2xl text-[11px] font-black uppercase tracking-widest hover:bg-emerald-500 transition-all disabled:opacity-40 flex items-center justify-center gap-2"
              >
                <Wallet size={14} /> Pay ${Number(order.total_price).toFixed(2)} from Wallet (balance ${walletBalance.toFixed(2)})
              </button>
            )}
          </div>
        )}

        {order.payment_status === "pending_verification" && (
          <div className="bg-blue-50 border border-blue-200 rounded-[2rem] p-6 flex gap-4">
            <Loader2 size={22} className="text-blue-600 shrink-0 mt-0.5 animate-spin" />
            <div>
              <h4 className="text-xs font-black text-blue-900 mb-1">Payment being confirmed</h4>
              <p className="text-[11px] text-blue-700 leading-relaxed">
                {order.products?.fulfilment_type === "instant"
                  ? "Your payment is being confirmed. Delivery follows automatically once it is confirmed — this page updates on its own."
                  : order.products?.fulfilment_type === "service"
                    ? "Your payment is being confirmed. Once it is confirmed, the store starts the work and posts progress on this page."
                    : "Your payment is being confirmed. Once it is confirmed, the store prepares and delivers your credentials — this page updates on its own."}
              </p>
            </div>
          </div>
        )}

        {/* Status Timeline — Z2U-style progression (2026-12-05): five
            named stages with the moment each one actually happened,
            taken from the order's event trail. Cancelled/refunded
            orders get a terminal card instead of a frozen ladder. */}
        {["Canceled", "Refunded"].includes(order.status) ? (
          <div className="bg-white rounded-[2rem] border border-slate-900/[0.07] p-6 shadow-card flex items-center gap-4">
            <div className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 border ${order.status === "Refunded" ? "bg-violet-50 border-violet-200 text-violet-500" : "bg-slate-50 border-slate-200 text-slate-400"}`}>
              {order.status === "Refunded" ? <Wallet size={18} /> : <XCircle size={18} />}
            </div>
            <div>
              <p className="text-sm font-black text-slate-900">{order.status === "Refunded" ? "Refunded to your wallet" : "Order cancelled"}</p>
              <p className="text-[11px] font-medium text-slate-400 mt-0.5">
                {(() => {
                  const ts = eventTime("auto_canceled") || eventTime("refunded") || eventTime("canceled");
                  return ts ? `${new Date(ts).toLocaleString()} — ` : "";
                })()}
                {order.status === "Refunded" ? "the full amount is back in your store wallet." : "see the order history below for details."}
              </p>
            </div>
          </div>
        ) : (
          <div className="bg-white rounded-[2rem] border border-slate-900/[0.07] p-6 shadow-card">
            <h3 className="text-[9px] font-black text-slate-400 uppercase tracking-widest mb-6">Delivery Timeline</h3>
            {disputeOpen && (
              <div className="mb-5 bg-red-50 border border-red-200 rounded-2xl px-4 py-3 flex gap-3">
                <AlertTriangle size={16} className="text-red-500 shrink-0 mt-0.5" />
                <p className="text-[11px] font-bold text-red-700 leading-relaxed">A dispute is open on this order — the timeline is paused and your payment stays frozen in escrow while the store reviews it.</p>
              </div>
            )}
            <div className="space-y-0">
              {FLOW_STEPS.map((step, i) => {
                const reached = flowReached[step.key];
                const isActiveStep = flowActive === step.key && !disputeOpen;
                const ts = flowTs[step.key];
                return (
                  <div key={step.key} className="flex items-start gap-4 relative">
                    {i < FLOW_STEPS.length - 1 && (
                      <div className={`absolute left-5 top-10 w-0.5 h-8 ${reached && flowReached[FLOW_STEPS[i + 1].key] ? "bg-primary-300" : "bg-slate-100"}`} />
                    )}
                    <motion.div
                      animate={{ scale: isActiveStep ? [1, 1.15, 1] : 1 }}
                      transition={{ repeat: isActiveStep ? Infinity : 0, duration: 2 }}
                      className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 border ${reached ? "bg-gradient-to-br from-primary-500 to-teal-500 border-transparent text-white shadow-cta" : "bg-slate-50 border-slate-200 text-slate-300"}`}
                    >
                      {reached ? <CheckCircle size={18} /> : <div className="w-2 h-2 rounded-full bg-slate-300" />}
                    </motion.div>
                    <div className="pb-8">
                      <p className={`text-sm font-black ${reached ? "text-slate-900" : "text-slate-300"}`}>{step.label}</p>
                      <p className={`text-[9px] font-bold uppercase tracking-widest mt-0.5 ${isActiveStep ? "text-primary-600" : "text-slate-300"}`}>
                        {disputeOpen && flowActive === step.key ? "Paused — dispute open" : isActiveStep ? "In Progress..." : reached ? "Complete" : "Pending"}
                      </p>
                      {reached && ts && (
                        <p className="text-[10px] font-medium text-slate-400 mt-0.5">{new Date(ts).toLocaleString()}</p>
                      )}
                      {step.key === "wait" && waitActive && holdUntilMs && (
                        <p className="text-[11px] font-bold text-primary-700 mt-1 tabular-nums">
                          Auto-confirms in {formatRemaining(holdUntilMs - nowMs)} · {new Date(holdUntilMs).toLocaleString()}
                        </p>
                      )}
                      {step.key === "delivering" && isPartial && (
                        <p className="text-[10px] font-bold text-slate-400 mt-0.5">{deliveredQty} of {order.quantity} units delivered so far</p>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Wait-for-confirmed panel — the escrow window made legible:
            what happens next, when it happens on its own, and the
            one button that ends it now. */}
        {waitActive && (
          <div className="bg-emerald-50 border border-emerald-200 rounded-[2rem] p-6 space-y-4">
            <div className="flex gap-4">
              <Clock size={22} className="text-emerald-600 shrink-0 mt-0.5" />
              <div>
                <h4 className="text-xs font-black text-emerald-900 mb-1">Delivered — waiting for your confirmation</h4>
                <p className="text-[11px] text-emerald-800 leading-relaxed">
                  Check your purchase now. Confirm receipt to release the escrow to the store — or do nothing and it
                  releases automatically{holdUntilMs ? <> in <span className="font-black tabular-nums">{formatRemaining(holdUntilMs - nowMs)}</span> (on {new Date(holdUntilMs).toLocaleString()})</> : null}.
                  {disputeDeadline && <> If anything is wrong, you can open a dispute until {disputeDeadline.toLocaleString()}.</>}
                </p>
              </div>
            </div>
            {canConfirm && (
              <button disabled={busy === "confirm_receipt"} onClick={() => act("confirm_receipt")} className="w-full py-3.5 min-h-[48px] bg-emerald-600 text-white rounded-2xl text-[11px] font-black uppercase tracking-widest hover:bg-emerald-500 transition-all disabled:opacity-40 flex items-center justify-center gap-2">
                <CheckCircle size={15} /> Confirm Receipt — Release Escrow
              </button>
            )}
          </div>
        )}

        {/* Service intake summary (fulfilment types) */}
        {intakeEntries.length > 0 && (
          <div className="bg-white rounded-[2rem] border border-slate-900/[0.07] p-6 shadow-card">
            <h3 className="text-[9px] font-black text-slate-400 uppercase tracking-widest mb-4">Service Details You Provided</h3>
            <div className="space-y-2.5">
              {intakeEntries.map(([k, v]) => (
                <div key={k} className="flex items-baseline justify-between gap-4">
                  <span className="text-xs font-bold text-slate-400">{humanizeKey(k)}</span>
                  <span className="text-xs font-bold text-slate-800 text-right break-all">{String(v)}</span>
                </div>
              ))}
            </div>
            <p className="text-[10px] text-slate-400 font-medium mt-4">The service is performed using exactly these details. If something above looks wrong, contact support before the work starts.</p>
          </div>
        )}

        {/* Partial delivery (fulfilment types) */}
        {isPartial && (
          <div className="bg-white rounded-[2rem] border border-primary-200 p-6 shadow-sm space-y-4">
            <h3 className="text-xs font-black text-slate-900 uppercase tracking-widest flex items-center gap-2">
              <Package size={14} className="text-primary-600" /> Partial Delivery — {deliveredQty} of {order.quantity} delivered
            </h3>
            <p className="text-[11px] text-slate-500 leading-relaxed">
              {deliveredQty} of your {order.quantity} units have been delivered{order.credential_username ? " — they are in the vault below" : ""}.
              The store can still deliver the remaining {order.quantity - deliveredQty}. You can confirm the delivered part now,
              and if the rest can't be delivered you can cancel the remainder for a pro-rated refund to your wallet
              {Number(order.service_fee ?? 0.5) > 0
                ? ` (the $${Number(order.service_fee ?? 0.5).toFixed(2)} service fee is not refundable).`
                : "."}
            </p>
            <div className="flex flex-wrap gap-3">
              {!partialConfirmed && (
                <button disabled={busy === "confirm_partial"} onClick={() => act("confirm_partial")} className="px-5 py-3 min-h-[44px] bg-emerald-600 text-white rounded-2xl text-[10px] font-black uppercase tracking-widest hover:bg-emerald-500 transition-all disabled:opacity-40 flex items-center gap-2">
                  <CheckCircle size={14} /> Confirm Delivered Part ({deliveredQty} of {order.quantity})
                </button>
              )}
              {partialConfirmed && (
                <span className="px-4 py-3 bg-emerald-50 border border-emerald-200 text-emerald-700 rounded-2xl text-[10px] font-black uppercase tracking-widest flex items-center gap-2">
                  <CheckCircle size={14} /> Delivered part confirmed
                </span>
              )}
              <button
                disabled={busy === "cancel_remainder"}
                onClick={() => { if (confirm(`Cancel the remaining ${order.quantity - deliveredQty} unit(s)? Their value will be refunded to your wallet (pro-rated, minus the service fee). The delivered part stays yours.`)) act("cancel_remainder"); }}
                className="px-5 py-3 min-h-[44px] bg-white border border-red-200 text-red-600 rounded-2xl text-[10px] font-black uppercase tracking-widest hover:bg-red-50 transition-all flex items-center gap-2 disabled:opacity-40"
              >
                <XCircle size={14} /> Cancel Remainder &amp; Refund
              </button>
            </div>
          </div>
        )}

        {/* Delivery proofs (fulfilment types) */}
        {proofs.length > 0 && (
          <div className="bg-white rounded-[2rem] border border-slate-900/[0.07] p-6 shadow-card">
            <h3 className="text-[9px] font-black text-slate-400 uppercase tracking-widest mb-4">Delivery Proofs</h3>
            <div className="space-y-3">
              {proofs.map((p) => (
                <div key={p.id} className="flex items-start justify-between gap-4 bg-slate-50 border border-slate-100 rounded-2xl px-4 py-3">
                  <div>
                    <p className="text-xs font-bold text-slate-800">
                      {p.kind === "completion" ? "Completion proof" : "Progress proof"}
                      {p.note ? <span className="block font-medium text-slate-500 mt-0.5">{p.note}</span> : null}
                    </p>
                    {p.file_url && (
                      <a href={p.file_url} target="_blank" rel="noreferrer" className="text-[11px] font-black text-primary-600 uppercase tracking-widest hover:underline">View proof file</a>
                    )}
                  </div>
                  <span className="text-[10px] font-bold text-slate-400 shrink-0">{new Date(p.created_at).toLocaleString()}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Credential Vault */}
        {hasCredentials ? (
          <div className="bg-white rounded-[2rem] border border-slate-900/[0.07] shadow-card overflow-hidden">
            <div className="bg-gradient-to-r from-primary-800 via-primary-700 to-teal-700 p-5 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 bg-white/20 rounded-xl flex items-center justify-center">
                  {revealed ? <ShieldCheck size={20} className="text-white" /> : <Lock size={20} className="text-white" />}
                </div>
                <div>
                  <h3 className="text-sm font-black text-white">Credential Vault</h3>
                  <p className="text-[10px] text-white/70 font-bold uppercase tracking-widest">
                    {revealed ? "Credentials Visible — Keep Secure" : "Tap to unlock your account access"}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setRevealed(!revealed)}
                className="flex items-center gap-2 px-4 py-2 bg-white/20 hover:bg-white/30 rounded-xl text-white text-[10px] font-black uppercase tracking-widest transition-all border border-white/30"
              >
                {revealed ? <EyeOff size={14} /> : <Eye size={14} />}
                {revealed ? "Hide" : "Reveal"}
              </button>
            </div>
            <AnimatePresence>
              {revealed ? (
                <motion.div key="revealed" initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }} className="p-6 space-y-4">
                  {deliveredUnits.length > 0 ? (
                    <>
                      {deliveredUnits.map((u, i) => {
                        const rows: { label: string; value: string; field: string }[] = [];
                        if (u.login_account) rows.push({ label: "Login Account", value: u.login_account, field: `Login ${i + 1}` });
                        if (u.login_password) rows.push({ label: "Login Password", value: u.login_password, field: `Password ${i + 1}` });
                        // Unit 1's 2FA secret also powers the live-code
                        // vault below — don't print it twice.
                        if (u.two_factor_code && !(i === 0 && order.two_factor_secret)) rows.push({ label: "2FA Code", value: u.two_factor_code, field: `2FA ${i + 1}` });
                        if (u.cookies) rows.push({ label: "Cookies", value: u.cookies, field: `Cookies ${i + 1}` });
                        if (u.bind_email) rows.push({ label: "Bind Email Address", value: u.bind_email, field: `Bind Email ${i + 1}` });
                        return (
                          <div key={i} className="space-y-3">
                            {deliveredUnits.length > 1 && (
                              <p className="text-[10px] font-black text-slate-500 uppercase tracking-widest pt-2">Account {i + 1}</p>
                            )}
                            {rows.map((cred) => (
                              <div key={cred.field} className="bg-slate-50/80 border border-slate-900/[0.06] rounded-2xl p-4">
                                <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest mb-2">{cred.label}</p>
                                <div className="flex items-center justify-between gap-3">
                                  <code className="text-sm font-mono font-bold text-slate-900 break-all">{cred.value}</code>
                                  <button
                                    onClick={() => copyToClipboard(cred.value, cred.field)}
                                    className="shrink-0 p-2 min-w-[44px] min-h-[44px] flex items-center justify-center hover:bg-white rounded-xl transition-all text-slate-400 hover:text-primary-600 border border-slate-200"
                                  >
                                    {copiedField === cred.field ? <Check size={16} className="text-emerald-600" /> : <Copy size={16} />}
                                  </button>
                                </div>
                              </div>
                            ))}
                            {u.additional_info && (
                              <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4">
                                <p className="text-[9px] font-black text-amber-600 uppercase tracking-widest mb-1">Additional Information</p>
                                <p className="text-sm text-amber-800">{u.additional_info}</p>
                              </div>
                            )}
                          </div>
                        );
                      })}
                      {order.two_factor_secret && (
                        <TotpVault secret={order.two_factor_secret} recoveryEmail={order.recovery_email} />
                      )}
                    </>
                  ) : (
                    <>
                      {[
                        { label: "Email / Username", value: order.credential_username as string, field: "Username" },
                        ...(order.credential_password ? [{ label: "Password", value: order.credential_password, field: "Password" }] : []),
                      ].map(cred => (
                        <div key={cred.field} className="bg-slate-50/80 border border-slate-900/[0.06] rounded-2xl p-4">
                          <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest mb-2">{cred.label}</p>
                          <div className="flex items-center justify-between gap-3">
                            <code className="text-sm font-mono font-bold text-slate-900 break-all">{cred.value}</code>
                            <button
                              onClick={() => copyToClipboard(cred.value, cred.field)}
                              className="shrink-0 p-2 min-w-[44px] min-h-[44px] flex items-center justify-center hover:bg-white rounded-xl transition-all text-slate-400 hover:text-primary-600 border border-slate-200"
                            >
                              {copiedField === cred.field ? <Check size={16} className="text-emerald-600" /> : <Copy size={16} />}
                            </button>
                          </div>
                        </div>
                      ))}
                      {order.two_factor_secret && (
                        <TotpVault secret={order.two_factor_secret} recoveryEmail={order.recovery_email} />
                      )}
                      {order.credential_notes && (
                        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4">
                          <p className="text-[9px] font-black text-amber-600 uppercase tracking-widest mb-1">Notes</p>
                          <p className="text-sm text-amber-800">{order.credential_notes}</p>
                        </div>
                      )}
                    </>
                  )}
                </motion.div>
              ) : (
                <motion.div key="locked" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="p-8 text-center">
                  <div className="w-16 h-16 rounded-2xl bg-slate-100 border border-slate-200 flex items-center justify-center mx-auto mb-3">
                    <Lock size={28} className="text-slate-300" />
                  </div>
                  <p className="text-xs font-bold text-slate-400">Your delivered credentials are stored here</p>
                  <p className="text-[10px] text-slate-300 mt-1">Click "Reveal" above to view them</p>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        ) : isService && isPaid && order.status !== "Disputed" ? (
          <div className="bg-white rounded-[2rem] border border-slate-900/[0.07] p-8 text-center shadow-card">
            <div className="w-16 h-16 rounded-2xl bg-primary-50 border border-primary-100 flex items-center justify-center mx-auto mb-4">
              <Package size={28} className="text-primary-600" />
            </div>
            <h3 className="text-sm font-black text-slate-900 mb-1">{order.status === "Delivering" ? "Service Completed" : "Service In Progress"}</h3>
            <p className="text-[11px] text-slate-400 max-w-sm mx-auto">
              {order.status === "Delivering"
                ? "The store has marked this service complete — review the proof above, then confirm receipt to release escrow."
                : "Payment confirmed. The store is performing your service using the details you provided — progress updates and proof will appear on this page."}
            </p>
          </div>
        ) : isPaid && order.status !== "Disputed" ? (
          <div className="bg-white rounded-[2rem] border border-slate-900/[0.07] p-8 text-center shadow-card">
            <motion.div animate={{ rotate: 360 }} transition={{ repeat: Infinity, duration: 2, ease: "linear" }} className="w-16 h-16 rounded-full border-4 border-slate-100 border-t-primary-600 mx-auto mb-4" />
            <h3 className="text-sm font-black text-slate-900 mb-1">Preparing Your Credentials</h3>
            <p className="text-[11px] text-slate-400 max-w-xs mx-auto">Payment confirmed. The store is preparing your delivery — credentials will appear in the vault above as soon as they are assigned.</p>
          </div>
        ) : null}

        {/* Buyer actions */}
        {(canConfirm || canDispute || canCancel || (disputeClosed && !!deliveredAtDate && ["PREPARING", "Delivering", "Completed"].includes(order.status))) && (
          <div className="bg-white rounded-[2rem] border border-slate-900/[0.07] p-6 shadow-card space-y-3">
            <h3 className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Order Actions</h3>
            <div className="flex flex-wrap gap-3">
              {canConfirm && (
                <button disabled={busy === "confirm_receipt"} onClick={() => act("confirm_receipt")} className="px-5 py-3 min-h-[44px] bg-emerald-600 text-white rounded-2xl text-[10px] font-black uppercase tracking-widest hover:bg-emerald-500 transition-all disabled:opacity-40 flex items-center gap-2">
                  <CheckCircle size={14} /> Confirm Receipt — Release Escrow
                </button>
              )}
              {canDispute && (
                <button onClick={() => setShowDispute(!showDispute)} className="px-5 py-3 min-h-[44px] bg-white border border-red-200 text-red-600 rounded-2xl text-[10px] font-black uppercase tracking-widest hover:bg-red-50 transition-all flex items-center gap-2">
                  <AlertTriangle size={14} /> Open a Dispute
                </button>
              )}
              {disputeClosed && deliveredAtDate && ["PREPARING", "Delivering", "Completed"].includes(order.status) && (
                <button disabled className="px-5 py-3 min-h-[44px] bg-slate-50 border border-slate-200 text-slate-300 rounded-2xl text-[10px] font-black uppercase tracking-widest flex items-center gap-2 cursor-not-allowed">
                  <AlertTriangle size={14} /> Open a Dispute
                </button>
              )}
              {canCancel && !confirmingCancel && (
                <button disabled={busy === "cancel"} onClick={() => setConfirmingCancel(true)} className="px-5 py-3 min-h-[44px] bg-white border border-slate-200 text-slate-500 rounded-2xl text-[10px] font-black uppercase tracking-widest hover:bg-slate-50 transition-all flex items-center gap-2 disabled:opacity-40">
                  <XCircle size={14} /> {isPaid ? "Cancel & Refund to Wallet" : "Cancel Order"}
                </button>
              )}
              {canCancel && confirmingCancel && (
                <div className="flex flex-wrap items-center gap-3 bg-red-50 border border-red-200 rounded-2xl px-4 py-3 w-full">
                  <p className="text-[12px] font-bold text-red-700 flex-1 min-w-[200px]">
                    {isPaid
                      ? "Cancel this order? The payment will be refunded to your store wallet."
                      : "Cancel this order?"}
                  </p>
                  <button disabled={busy === "cancel"} onClick={() => act("cancel")} className="px-5 py-3 min-h-[44px] bg-red-600 text-white rounded-xl text-[10px] font-black uppercase tracking-widest hover:bg-red-500 transition-all disabled:opacity-40">
                    {busy === "cancel" ? "Cancelling…" : "Yes, Cancel Order"}
                  </button>
                  <button onClick={() => setConfirmingCancel(false)} className="px-5 py-3 min-h-[44px] bg-white border border-slate-200 text-slate-600 rounded-xl text-[10px] font-black uppercase tracking-widest hover:bg-slate-50 transition-all">
                    Keep Order
                  </button>
                </div>
              )}
            </div>
            {canDispute && disputeDeadline && (
              <p className="text-[10px] text-slate-400 font-medium">You can open a dispute until {disputeDeadline.toLocaleString()} — 72 hours (3 days) after delivery.</p>
            )}
            {disputeClosed && disputeDeadline && ["PREPARING", "Delivering", "Completed"].includes(order.status) && (
              <p className="text-[10px] text-red-500 font-bold">The dispute window closed on {disputeDeadline.toLocaleString()} — disputes can be opened within 72 hours (3 days) of delivery. If you still need help, contact support via the chat widget.</p>
            )}
            {showDispute && (
              <div className="pt-2 space-y-3">
                <textarea
                  value={disputeReason}
                  onChange={(e) => setDisputeReason(e.target.value)}
                  maxLength={2000}
                  rows={3}
                  placeholder="Describe the problem (e.g. credentials don't work, wrong account)…"
                  className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-3 text-sm focus:outline-none focus:border-red-300 transition-all resize-none"
                />
                <button
                  disabled={busy === "dispute" || disputeReason.trim().length < 5}
                  onClick={() => act("dispute", { reason: disputeReason.trim() })}
                  className="px-5 py-3 min-h-[44px] bg-red-600 text-white rounded-2xl text-[10px] font-black uppercase tracking-widest hover:bg-red-500 transition-all disabled:opacity-40"
                >
                  {busy === "dispute" ? "Opening…" : "Submit Dispute"}
                </button>
                <p className="text-[10px] text-slate-400 font-medium">Your payment stays frozen in escrow while the dispute is reviewed. The store can replace the item or refund you to your wallet.</p>
              </div>
            )}
          </div>
        )}

        {/* Invoice (P4) — printable receipt for paid orders */}
        {isPaid && (
          <div className="flex justify-end">
            <Link
              href={`/order/${order.id}/invoice`}
              className="px-5 py-3 min-h-[44px] bg-white border border-slate-200 text-slate-600 rounded-2xl text-[10px] font-black uppercase tracking-widest hover:bg-slate-50 transition-all"
            >
              View / Print Invoice
            </Link>
          </div>
        )}

        {/* Review (P3) — bound to THIS completed order */}
        {order.status === "Completed" && (
          <OrderReview order={order} />
        )}

        {/* Confirmation trail (P1 events) */}
        {Array.isArray((order as any).events) && (order as any).events.length > 0 && (
          <div className="bg-white rounded-[2rem] border border-slate-900/[0.07] p-6 shadow-card">
            <h3 className="text-[9px] font-black text-slate-400 uppercase tracking-widest mb-4">Order History</h3>
            <div className="space-y-3">
              {(order as any).events.map((e: any) => (
                <div key={e.id}>
                  <div className="flex items-baseline justify-between gap-4">
                    <span className="text-xs font-bold text-slate-700">{ORDER_EVENT_LABELS[e.event] || "Order update"}</span>
                    <span className="text-[10px] font-bold text-slate-400 shrink-0">{new Date(e.created_at).toLocaleString()}</span>
                  </div>
                  {e.detail && <p className="text-[11px] text-slate-500 font-medium mt-0.5 leading-relaxed">{e.detail}</p>}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Escrow banner */}
        <div className="bg-blue-50 border border-blue-200 rounded-[2rem] p-5 flex gap-4">
          <ShieldCheck size={22} className="text-blue-600 shrink-0 mt-0.5" />
          <div>
            <h4 className="text-xs font-black text-blue-900 mb-1">Escrow Protection</h4>
            <p className="text-[11px] text-blue-700 leading-relaxed">
              {order.payment_status === "unpaid" && "Once you pay, your money is held in escrow — it is only released after delivery and your confirmation (or 3 days after delivery)."}
              {order.payment_status === "pending_verification" && "Your payment is being confirmed. Escrow starts the moment it is confirmed."}
              {isPaid && order.escrow_state === "in_escrow" && `Your payment is held in escrow${order.escrow_hold_until ? ` until ${new Date(order.escrow_hold_until).toLocaleString()}` : ""}. Confirm receipt to release it early, or open a dispute if something is wrong.`}
              {isPaid && order.escrow_state === "completed" && "This order's escrow has completed — payment released to the store."}
              {order.payment_status === "refunded" && "This order was refunded to your store wallet. Check your dashboard for the credit."}
            </p>
          </div>
        </div>

        <div className="text-center">
          <Link href="/dashboard" className="inline-block py-3 -my-1.5 text-[10px] font-black uppercase tracking-widest text-slate-400 hover:text-slate-700 transition-colors">← Back to my orders</Link>
        </div>
      </div>
    </div>
  );
}

const ORDER_EVENT_LABELS: Record<string, string> = {
  created: "Order placed",
  payment_submitted: "Payment submitted",
  payment_verified: "Payment confirmed — escrow started",
  payment_rejected: "Payment rejected",
  delivered: "Delivered",
  completed: "Completed — escrow released",
  canceled: "Canceled",
  auto_canceled: "Auto-cancelled — refunded to your wallet",
  refunded: "Refunded to wallet",
  dispute_opened: "Dispute opened",
  dispute_resolved: "Dispute resolved",
  progress: "Progress update",
  proof_added: "Proof attached by the store",
  partial_confirmed: "Delivered part confirmed",
  partial_canceled: "Remainder cancelled — refunded",
  // Legacy event keys written by the older order engine — mapped so
  // buyer-facing history never shows a raw internal key.
  trading_started: "Store started work on your order",
  delivery_confirmed: "Delivery confirmed",
  delivery_resent: "Delivery details re-sent",
};

/** Review form bound to a completed order (P3). One review per order;
 *  the server enforces ownership + completion. */
function OrderReview({ order }: { order: any }) {
  const existing = order.review;
  const [rating, setRating] = useState(5);
  const [delivery, setDelivery] = useState(0);
  const [service, setService] = useState(0);
  const [description, setDescription] = useState(0);
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(!!existing);

  if (done) {
    return (
      <div className="bg-white rounded-[2rem] border border-emerald-100 p-6 shadow-sm">
        <h3 className="text-xs font-black text-slate-900 uppercase tracking-widest mb-1">Thanks for your feedback</h3>
        <p className="text-xs text-slate-500 font-medium">Your review for this order has been recorded and appears on the product page.</p>
      </div>
    );
  }

  async function submit() {
    setBusy(true);
    try {
      const res = await fetch("/api/reviews", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          order_id: order.id,
          rating,
          comment: comment.trim(),
          delivery_rating: delivery || undefined,
          service_rating: service || undefined,
          description_rating: description || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Could not save the review");
      toast.success("Review published — thank you!");
      setDone(true);
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setBusy(false);
    }
  }

  const Stars = ({ value, onPick }: { value: number; onPick: (n: number) => void }) => (
    <span className="flex items-center gap-0.5">
      {[1, 2, 3, 4, 5].map((i) => (
        <button key={i} type="button" onClick={() => onPick(i)} className="p-0.5">
          <Star size={16} className={i <= value ? "text-yellow-500 fill-current" : "text-slate-300"} />
        </button>
      ))}
    </span>
  );

  return (
    <div className="bg-white rounded-[2rem] border border-slate-900/[0.07] p-6 shadow-card space-y-4">
      <h3 className="text-xs font-black text-slate-900 uppercase tracking-widest">Rate this order</h3>
      <div className="flex items-center justify-between">
        <span className="text-xs font-bold text-slate-500">Overall</span>
        <Stars value={rating} onPick={setRating} />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs font-bold text-slate-500">
        <div className="flex items-center justify-between sm:flex-col sm:items-start gap-1.5">Delivery speed <Stars value={delivery} onPick={setDelivery} /></div>
        <div className="flex items-center justify-between sm:flex-col sm:items-start gap-1.5">Service quality <Stars value={service} onPick={setService} /></div>
        <div className="flex items-center justify-between sm:flex-col sm:items-start gap-1.5">Item as described <Stars value={description} onPick={setDescription} /></div>
      </div>
      <textarea
        value={comment}
        onChange={(e) => setComment(e.target.value)}
        maxLength={2000}
        rows={3}
        placeholder="How was the account and the delivery?"
        className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-3 text-sm focus:outline-none focus:border-primary-500 transition-all resize-none"
      />
      <button
        onClick={submit}
        disabled={busy || comment.trim().length < 3}
        className="px-6 py-3 bg-slate-900 text-white rounded-2xl text-[10px] font-black uppercase tracking-widest hover:bg-slate-800 transition-all disabled:opacity-40"
      >
        {busy ? "Publishing…" : "Publish Review"}
      </button>
    </div>
  );
}
