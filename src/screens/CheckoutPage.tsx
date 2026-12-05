"use client";

// AccountStoreOne — checkout.
// Real payment state machine (completion build):
//   1. The order is created server-side via POST /api/orders, which checks
//      and reserves stock. The order starts UNPAID.
//   2a. Wallet rail (the ONLY payment rail — owner decision
//       2026-12-05: payments are MANUAL): balance is debited in the
//       same transaction; the order is paid immediately and
//       auto-delivery runs. Buyers top the wallet up by manual
//       transfer from their dashboard (claim → admin verification →
//       credit); an under-funded wallet is signposted there. Stripe
//       stays dormant in config and is NOT advertised at checkout.
//   2c. Free orders (owner order 2026-12-02): when the payable total
//       computes to exactly $0 — a $0 product, or a coupon covering the
//       full subtotal (the service fee is not charged in that case) —
//       NO payment UI is shown at all: no card, no wallet requirement.
//       The server settles the order as paid inside createOrder and
//       delivery/escrow proceed exactly like a paid order.
// This is an international store (owner ruling 2026-11-01) with
// MANUAL payments (owner decision 2026-12-05): wallet only at
// checkout; the wallet itself is funded by verified manual transfers.
// An unpaid order NEVER displays as paid anywhere in the app.

import React, { useEffect, useRef, useState } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import {
  ShieldCheck, Lock, CheckCircle, Wallet,
  ArrowLeft, Shield, AlertCircle, ChevronRight, Loader2,
  Package, Mail, CheckCheck, Clock, Gift
} from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { auth } from "../lib/auth-client";
import { deliveryInfo, etaLine } from "../lib/fulfilment";
import { toast } from "react-hot-toast";
import { PageLoader } from "../components/SkeletonUI";
import { ProductImage } from "../components/ProductImage";

interface Product {
  id: string; title: string; price: number; image: string; stock: number;
  category?: string;
  fulfilment_type?: string;
  delivery_eta_hours?: number | null;
  min_quantity?: number;
  variants?: { label: string; priceDelta: number; stock?: number | null }[] | null;
}

// SERVICE intake field (from the category's intake_schema).
interface IntakeField {
  key: string; label: string; type: string; required?: boolean; options?: string[];
}

interface PaymentConfig {
  store_open?: boolean;
  service_fee?: number;
}

const STEPS = [
  { id: 1, label: "Review Order",    icon: Package },
  { id: 2, label: "Payment",         icon: Wallet },
  { id: 3, label: "Confirmation",    icon: CheckCheck },
];

export function CheckoutPage() {
  const params = useParams();
  const productId = Array.isArray(params.productId) ? params.productId[0] : params.productId;
  const router = useRouter();
  const searchParams = useSearchParams();
  const qtyParam = Math.max(1, parseInt(searchParams.get("quantity") || "1") || 1);
  const variantLabel = searchParams.get("variant") || "";

  const [product, setProduct] = useState<Product | null>(null);
  const [loading, setLoading] = useState(true);
  const [step, setStep] = useState(1);
  const [paymentMethod, setPaymentMethod] = useState<string>("wallet");
  const [processing, setProcessing] = useState(false);
  const [email, setEmail] = useState("");
  const [payConfig, setPayConfig] = useState<PaymentConfig | null>(null);
  const [walletBalance, setWalletBalance] = useState<number | null>(null);
  const [createdOrderId, setCreatedOrderId] = useState<string | null>(null);
  const [paidViaWallet, setPaidViaWallet] = useState(false);
  const [placedFree, setPlacedFree] = useState(false);
  // Coupon (P5): applied only after server-side validation.
  const [couponInput, setCouponInput] = useState("");
  const [appliedCoupon, setAppliedCoupon] = useState<{ code: string; discount: number } | null>(null);
  const [couponBusy, setCouponBusy] = useState(false);
  // SERVICE intake (fulfilment types): the category's intake form is
  // collected on step 1, BEFORE payment, and stored on the order.
  const [intakeSchema, setIntakeSchema] = useState<IntakeField[]>([]);
  const [intake, setIntake] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!productId) return;
    (async () => {
      const [prodRes, cfgRes, meRes] = await Promise.all([
        fetch(`/api/db/products?id=eq.${productId}`).then((r) => r.json()).catch(() => null),
        fetch("/api/payments/config").then((r) => r.json()).catch(() => null),
        auth.getSession().catch(() => ({ data: { session: null } })),
      ]);
      const row = prodRes?.data?.[0];
      if (row) {
        setProduct(row);
        // Service products: load the category's intake schema so the
        // buyer can provide the required details before paying.
        if (row.fulfilment_type === "service" && row.category) {
          const catRes = await fetch(`/api/db/categories?name=eq.${encodeURIComponent(row.category)}`).then((r) => r.json()).catch(() => null);
          const schema = catRes?.data?.[0]?.intake_schema;
          if (Array.isArray(schema)) setIntakeSchema(schema as IntakeField[]);
        }
      }
      if (cfgRes) {
        setPayConfig(cfgRes);
        // Wallet is the only payment method at checkout (manual
        // payments model) — it is always the selection.
        setPaymentMethod("wallet");
      }
      const session = (meRes as any)?.data?.session;
      if (session?.user?.email) setEmail(session.user.email);
      if (session) {
        const w = await fetch("/api/wallet").then((r) => r.json()).catch(() => null);
        if (w) setWalletBalance(Number(w.wallet?.balance ?? w.balance) || 0);
      }
      setLoading(false);
    })();
  }, [productId]);

  // Admin-configurable service charge (Settings → Payments), served by
  // /api/payments/config; 0.50 is only the pre-load/default fallback —
  // the server recomputes from the setting when the order is created.
  const serviceFee = Number(payConfig?.service_fee ?? 0);
  // Variant + min-quantity rules (P2) mirror the server's pricing.
  // The catalog stores some products' variants as a JSON *string*
  // ("[]") rather than an array — assuming an array here crashed the
  // whole checkout into the error boundary (found in the WS4 mobile
  // audit, 2026-12-05). Coerce exactly like AdminProducts does.
  const variantList = Array.isArray(product?.variants) ? product.variants : [];
  const activeVariant = variantList.find((v) => v.label === variantLabel) || null;
  const unitPrice = (product?.price || 0) + (activeVariant ? Number(activeVariant.priceDelta) || 0 : 0);
  const minQty = Math.max(1, product?.min_quantity || 1);
  const qty = Math.max(minQty, qtyParam);
  const stockCap = activeVariant && activeVariant.stock != null ? Number(activeVariant.stock) : (product?.stock || 0);
  const subtotal = unitPrice * qty;
  const discount = appliedCoupon?.discount || 0;
  // Free orders (owner order 2026-12-02): the service fee applies only
  // when something is payable for the merchandise itself. A $0 product,
  // or a coupon covering the full subtotal, totals exactly $0.00 — and
  // checkout must then ask for NO payment at all (no card, no wallet
  // balance). Mirrors the server rule in createOrder.
  const merchandiseTotal = Math.max(0, subtotal - discount);
  const effectiveFee = merchandiseTotal > 0 ? serviceFee : 0;
  const total = merchandiseTotal + effectiveFee;
  const isFree = total === 0;
  const storeClosed = payConfig?.store_open === false;
  const outOfStock = !product || stockCap <= 0 || qty > stockCap || storeClosed;
  const walletSufficient = walletBalance !== null && walletBalance >= total;
  const isService = product?.fulfilment_type === "service";
  // Buyer-visible ETA promise (video-gap #1) — wording from fulfilment.ts.
  const etaText = etaLine(product?.delivery_eta_hours);
  // ALL delivery wording on every checkout step comes from the ONE
  // source (src/lib/fulfilment.ts) so a manual product says "Manual"
  // everywhere and an instant product says "Instant" everywhere —
  // no per-screen strings (Fix Round 4, item 1).
  const info = deliveryInfo(product?.fulfilment_type);
  const missingIntake = isService
    ? intakeSchema.filter((f) => f.required && !(intake[f.key] || "").trim())
    : [];

  // WS15-F1: one idempotency key per checkout attempt. Generated lazily
  // on the first submit and REUSED by every retry of that attempt (a
  // lost response or a double click replays to the same order instead
  // of creating a duplicate). A different product/quantity/variant is
  // a different attempt and gets a fresh key.
  const idempotencyKeyRef = useRef<string | null>(null);
  useEffect(() => {
    idempotencyKeyRef.current = null;
  }, [productId, qty, variantLabel]);

  async function api(path: string, body?: any, headers?: Record<string, string>) {
    const res = await fetch(path, {
      method: body ? "POST" : "GET",
      credentials: "same-origin",
      headers: body ? { "Content-Type": "application/json", ...headers } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      // Bounded (WS3 R-10): the checkout POST must fail visibly, not spin forever.
      signal: AbortSignal.timeout(15_000),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error || `Request failed (${res.status})`);
    return json;
  }

  async function applyCoupon() {
    const code = couponInput.trim().toUpperCase();
    if (!code || !product) return;
    setCouponBusy(true);
    try {
      const res = await fetch("/api/coupons/validate", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, product_id: product.id, quantity: qty, variant_label: variantLabel || undefined }),
      });
      const json = await res.json();
      if (!res.ok || !json.valid) throw new Error(json.error || "This code can't be applied");
      setAppliedCoupon({ code: json.code, discount: Number(json.discount) || 0 });
      toast.success(`Coupon applied — you save $${Number(json.discount).toFixed(2)}`);
    } catch (e: any) {
      setAppliedCoupon(null);
      toast.error(e.message);
    } finally {
      setCouponBusy(false);
    }
  }

  // Step 1 → 2 transition (premium redesign spec 4.4): extracted so the
  // in-page Continue button and the mobile sticky pay bar run the exact
  // same validation — one behaviour, two surfaces.
  const continueToPayment = () => {
    if (isService && missingIntake.length > 0) {
      toast.error(`Please fill in the required service details: ${missingIntake.map((f) => f.label).join(", ")}`);
      return;
    }
    setStep(2);
  };

  const handlePlaceOrder = async () => {
    if (isService && missingIntake.length > 0) {
      toast.error(`Please fill in the required service details: ${missingIntake.map((f) => f.label).join(", ")}`);
      return;
    }
    // WS7-15: there is no delivery-email field any more — the order is
    // tied to the signed-in account and credentials land in its vault.
    if (storeClosed) { toast.error("The store is temporarily closed and not accepting new orders"); return; }
    if (outOfStock) { toast.error("This product is out of stock"); return; }
    if (!isFree && paymentMethod === "wallet" && !walletSufficient) { toast.error("Insufficient wallet balance — use Add Balance to top up your wallet, then come back to pay"); return; }

    setProcessing(true);
    try {
      const { data: { session } } = await auth.getSession();
      if (!session) {
        toast.error("Please sign in to complete your purchase");
        router.push(`/login?next=${encodeURIComponent(`/checkout/${productId}?quantity=${qty}`)}`);
        return;
      }

      let orderId = createdOrderId;
      if (!orderId) {
        if (!idempotencyKeyRef.current) {
          idempotencyKeyRef.current =
            typeof crypto !== "undefined" && "randomUUID" in crypto
              ? crypto.randomUUID()
              : "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
                  const r = (Math.random() * 16) | 0;
                  return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
                });
        }
        const created = await api("/api/orders", {
          product_id: product!.id,
          quantity: qty,
          customer_email: email,
          payWithWallet: !isFree && paymentMethod === "wallet",
          variant_label: variantLabel || undefined,
          coupon_code: appliedCoupon?.code || undefined,
          intake_data: isService ? intake : undefined,
        }, { "Idempotency-Key": idempotencyKeyRef.current });
        orderId = created.order.id;
        setCreatedOrderId(orderId);
        if (isFree) setPlacedFree(true);
        else if (paymentMethod === "wallet") setPaidViaWallet(true);
      }

      setStep(3);
      setTimeout(() => router.push(`/order/${orderId}`), 2500);
    } catch (err: any) {
      toast.error(err.message || "Order failed");
      setProcessing(false);
    }
  };

  if (loading) return <PageLoader label="Initializing Secure Checkout..." />;
  if (!product) return <div className="p-8 text-center">Product not found.</div>;

  // Wallet only (manual payments model, owner decision 2026-12-05).
  // The wallet is funded by manual transfer + admin verification from
  // the dashboard — there is no card tile at checkout.
  const methods: { id: string; label: string; icon: React.ReactNode; disabled?: boolean; note?: string }[] = [
    { id: "wallet", label: "Store Wallet", icon: <Wallet size={18} />, note: walletBalance === null ? "Sign in to use" : `Balance $${walletBalance.toFixed(2)}` },
  ];

  return (
    <div className="min-h-screen text-slate-900 font-sans overflow-x-clip">
      <div className="fixed inset-0 overflow-hidden pointer-events-none" aria-hidden>
        <div className="absolute top-0 left-1/4 w-[600px] h-[400px] bg-primary-500/5 blur-[150px] rounded-full" />
        <div className="absolute bottom-0 right-1/4 w-[400px] h-[400px] bg-blue-500/5 blur-[100px] rounded-full" />
      </div>

      <div className="max-w-5xl mx-auto px-4 py-6 sm:py-10 relative z-10">
        <div className="flex items-center gap-4 mb-8 sm:mb-10">
          <button onClick={() => router.back()} className="btn-secondary p-3 rounded-2xl">
            <ArrowLeft size={20} className="text-slate-600" />
          </button>
          <div>
            <h1 className="text-2xl sm:text-3xl font-display font-bold text-slate-900 tracking-tight">Secure Checkout</h1>
            <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mt-0.5 flex items-center gap-2">
              <Lock size={10} className="text-primary-600" /> Escrow Buyer Protection Active
            </p>
          </div>
        </div>

        {/* Step Indicator */}
        <div className="flex items-center justify-between mb-8 sm:mb-10 relative">
          <div className="absolute top-5 left-0 right-0 h-0.5 bg-slate-200 mx-10" />
          <motion.div
            className="absolute top-5 left-0 h-0.5 bg-primary-500 mx-10"
            animate={{ width: `${((step - 1) / (STEPS.length - 1)) * (100 - (20 / STEPS.length))}%` }}
            transition={{ duration: 0.5 }}
          />
          {STEPS.map(s => {
            const Icon = s.icon;
            const done = step > s.id;
            const active = step === s.id;
            return (
              <div key={s.id} className="flex flex-col items-center gap-2 z-10">
                <motion.div
                  animate={{
                    backgroundColor: done ? "#17995c" : active ? "#17995c" : "#f1f5f9",
                    borderColor: done || active ? "#17995c" : "#e2e8f0",
                  }}
                  className="w-10 h-10 rounded-2xl border-2 flex items-center justify-center shadow-sm"
                >
                  {done ? (
                    <CheckCircle size={18} className="text-white" />
                  ) : (
                    <Icon size={18} className={active ? "text-white" : "text-slate-400"} />
                  )}
                </motion.div>
                <span className={`text-[9px] font-black uppercase tracking-widest ${active ? "text-primary-600" : done ? "text-slate-500" : "text-slate-300"}`}>
                  {s.id === 2 && isFree ? "Free Order" : s.label}
                </span>
              </div>
            );
          })}
        </div>

        {outOfStock && step < 3 && (
          <div className="mb-8 bg-red-50 border border-red-200 rounded-[2rem] p-6 flex gap-4">
            <AlertCircle size={24} className="text-red-500 shrink-0 mt-0.5" />
            <div>
              <h4 className="text-sm font-black text-red-900 mb-1">Out of stock</h4>
              <p className="text-[12px] text-red-700 leading-relaxed">This product has no stock available for the requested quantity right now. Please check back later or pick another product.</p>
            </div>
          </div>
        )}

        <AnimatePresence mode="wait">
          {step === 1 && (
            <motion.div key="s1" initial={{ opacity: 0, x: 40 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -40 }}
              className="grid grid-cols-1 lg:grid-cols-12 gap-8"
            >
              <div className="lg:col-span-7 space-y-6 min-w-0">
                <div className="bg-white rounded-[1.75rem] sm:rounded-[2.5rem] border border-slate-900/[0.07] p-5 sm:p-8 shadow-card">
                  <h3 className="text-xs font-black text-slate-400 uppercase tracking-widest mb-6 flex items-center gap-2">
                    <Package size={14} className="text-primary-600" /> Order Review
                  </h3>
                  <div className="flex gap-4 sm:gap-5">
                    <ProductImage src={product.image} className="w-20 h-20 rounded-2xl object-cover border border-slate-900/[0.06] ring-1 ring-slate-900/[0.04] shrink-0 shadow-card" alt={product.title} />
                    <div>
                      <h4 className="text-sm font-bold text-slate-900 leading-relaxed mb-2">{product.title}</h4>
                      <span className="inline-block text-[10px] font-black text-primary-600 bg-primary-50 border border-primary-100 px-2.5 py-1 rounded-lg">
                        x{qty} Unit{qty > 1 ? "s" : ""}
                      </span>
                      <span className={`ml-2 inline-block text-[10px] font-black px-2.5 py-1 rounded-lg border ${product.stock > 0 ? "text-emerald-600 bg-emerald-50 border-emerald-100" : "text-red-500 bg-red-50 border-red-100"}`}>
                        {product.stock > 0 ? "In stock" : "Out of stock"}
                      </span>
                      {etaText && (
                        <p className="mt-2.5 flex items-center gap-1.5 text-xs font-bold text-slate-500">
                          <Clock size={13} className="text-primary-600" /> {etaText}
                        </p>
                      )}
                    </div>
                  </div>
                </div>

                {isService && (
                  <div className="bg-white rounded-[1.75rem] sm:rounded-[2.5rem] border border-slate-900/[0.07] p-5 sm:p-8 shadow-card">
                    <h3 className="text-xs font-black text-slate-400 uppercase tracking-widest mb-2 flex items-center gap-2">
                      <Package size={14} className="text-primary-600" /> Service Details
                    </h3>
                    <p className="text-[12px] text-slate-500 leading-relaxed mb-5">
                      This is a service — the store performs the work for you. Please provide the details below
                      <span className="font-bold text-slate-700"> before paying</span>. Double-check them carefully:
                      you are responsible for the details you enter, and the service is performed using exactly these details.
                    </p>
                    {intakeSchema.length === 0 ? (
                      <p className="text-[12px] font-bold text-slate-500">No extra details are required for this service.</p>
                    ) : (
                      <div className="space-y-4">
                        {intakeSchema.map((f) => (
                          <div key={f.key}>
                            <label className="block text-[11px] font-black text-slate-500 uppercase tracking-widest mb-1.5">
                              {f.label}{f.required ? <span className="text-red-500"> *</span> : <span className="text-slate-300 normal-case tracking-normal"> (optional)</span>}
                            </label>
                            {f.type === "select" && f.options && f.options.length > 0 ? (
                              <select
                                value={intake[f.key] || ""}
                                onChange={(e) => setIntake((s) => ({ ...s, [f.key]: e.target.value }))}
                                className="field w-full rounded-2xl px-4 py-3.5 text-sm font-medium"
                              >
                                <option value="">Select…</option>
                                {f.options.map((o) => <option key={o} value={o}>{o}</option>)}
                              </select>
                            ) : f.type === "boolean" ? (
                              <select
                                value={intake[f.key] || ""}
                                onChange={(e) => setIntake((s) => ({ ...s, [f.key]: e.target.value }))}
                                className="field w-full rounded-2xl px-4 py-3.5 text-sm font-medium"
                              >
                                <option value="">Select…</option>
                                <option value="Yes">Yes</option>
                                <option value="No">No</option>
                              </select>
                            ) : f.type === "textarea" ? (
                              <textarea
                                value={intake[f.key] || ""}
                                onChange={(e) => setIntake((s) => ({ ...s, [f.key]: e.target.value }))}
                                rows={3}
                                className="field w-full rounded-2xl px-4 py-3.5 text-sm font-medium"
                              />
                            ) : (
                              <input
                                type={f.type === "number" ? "number" : "text"}
                                value={intake[f.key] || ""}
                                onChange={(e) => setIntake((s) => ({ ...s, [f.key]: e.target.value }))}
                                className="field w-full rounded-2xl px-4 py-3.5 text-sm font-medium"
                              />
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                <div className="bg-white rounded-[1.75rem] sm:rounded-[2.5rem] border border-slate-900/[0.07] p-5 sm:p-8 shadow-card">
                  <h3 className="text-xs font-black text-slate-400 uppercase tracking-widest mb-5 flex items-center gap-2">
                    <CheckCheck size={14} className="text-emerald-600" /> What You Get
                  </h3>
                  <div className="space-y-3">
                    {info.checkoutPoints.map((item, i) => (
                      <div key={i} className="flex items-center gap-3">
                        <div className="w-5 h-5 rounded-lg bg-emerald-50 border border-emerald-100 flex items-center justify-center shrink-0">
                          <CheckCircle size={12} className="text-emerald-600" />
                        </div>
                        <span className="text-sm text-slate-700 font-medium">{item}</span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="bg-primary-50/80 border border-primary-200/70 rounded-[2rem] p-6 flex gap-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
                  <ShieldCheck size={24} className="text-primary-600 shrink-0 mt-0.5" />
                  <div>
                    <h4 className="text-sm font-black text-emerald-950 mb-1">Escrow Protection</h4>
                    <p className="text-[11px] text-emerald-900/70 leading-relaxed">
                      Your payment is held in escrow until delivery. After delivery you have 3 days (72 hours) to confirm receipt or open a dispute — disputes are resolved with a replacement or a refund to your store wallet.
                    </p>
                  </div>
                </div>
              </div>

              <div className="lg:col-span-5 min-w-0">
                <div className="bg-[linear-gradient(180deg,#ffffff_0%,#fbfdfc_100%)] rounded-[1.75rem] sm:rounded-[2.5rem] border border-slate-900/[0.07] p-5 sm:p-8 shadow-panel lg:sticky lg:top-24 space-y-6 tabular-nums">
                  <h3 className="text-xs font-black text-slate-400 uppercase tracking-widest">Price Breakdown</h3>
                  {storeClosed && (
                    <div className="bg-red-50 border border-red-100 rounded-2xl px-4 py-3 text-[12px] font-bold text-red-600">
                      The store is temporarily closed — new orders are paused. Please check back soon.
                    </div>
                  )}
                  <div className="space-y-3">
                    <div className="flex justify-between text-sm">
                      <span className="text-slate-500">Subtotal ({qty}x{activeVariant ? ` · ${activeVariant.label}` : ""})</span>
                      <span className="font-bold text-slate-900">${subtotal.toFixed(2)}</span>
                    </div>
                    {appliedCoupon && (
                      <div className="flex justify-between text-sm">
                        <span className="text-emerald-600 font-bold">Coupon {appliedCoupon.code}</span>
                        <span className="font-bold text-emerald-600">-${discount.toFixed(2)}</span>
                      </div>
                    )}
                    {effectiveFee > 0 && (
                      <div className="flex justify-between text-sm">
                        <span className="text-slate-500">Service Fee</span>
                        <span className="font-bold text-slate-900">${effectiveFee.toFixed(2)}</span>
                      </div>
                    )}
                    <div className="flex justify-between text-sm">
                      <span className="text-slate-500">Buyer Protection</span>
                      <span className="font-bold text-emerald-600">FREE</span>
                    </div>
                    <div className="pt-4 border-t border-slate-100 flex justify-between">
                      <span className="font-black text-slate-900 text-sm uppercase tracking-wide">Total</span>
                      <div className="text-right">
                        <span className="text-2xl font-black text-primary-600 tracking-tight tabular-nums">${total.toFixed(2)}</span>
                        <p className="text-[9px] text-slate-400 font-bold uppercase">USD</p>
                      </div>
                    </div>
                  </div>
                  {/* Coupon (P5) */}
                  <div>
                    {appliedCoupon ? (
                      <div className="flex items-center justify-between bg-emerald-50 border border-emerald-100 rounded-2xl px-4 py-3">
                        <span className="text-[12px] font-black text-emerald-700 uppercase tracking-widest">{appliedCoupon.code} applied</span>
                        <button onClick={() => { setAppliedCoupon(null); setCouponInput(""); }} className="text-[11px] font-black text-emerald-600 uppercase tracking-widest hover:underline">Remove</button>
                      </div>
                    ) : (
                      <div className="flex gap-2">
                        <input
                          value={couponInput}
                          onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                          placeholder="Coupon code"
                          className="field flex-1 min-w-0 rounded-2xl px-4 py-3.5 text-sm font-bold uppercase placeholder:normal-case placeholder:font-medium"
                        />
                        <button onClick={applyCoupon} disabled={couponBusy || !couponInput.trim()} className="btn-primary px-5 py-3.5 rounded-2xl text-[11px] font-black uppercase tracking-widest disabled:opacity-40">
                          {couponBusy ? "…" : "Apply"}
                        </button>
                      </div>
                    )}
                  </div>
                  {isService && missingIntake.length > 0 && (
                    <p className="text-[11px] font-bold text-red-500 leading-relaxed">
                      Please fill in the required service details first: {missingIntake.map((f) => f.label).join(", ")}.
                    </p>
                  )}
                  <button
                    disabled={outOfStock}
                    onClick={continueToPayment}
                    className="btn-primary w-full py-4 text-xs font-black uppercase tracking-widest rounded-2xl flex items-center justify-center gap-2 disabled:opacity-40"
                  >
                    {isFree ? <>Continue — Free Order <ChevronRight size={16} /></> : <>Continue to Payment <ChevronRight size={16} /></>}
                  </button>
                  <div className="flex justify-center gap-4">
                    {[<Shield key="a" size={12} />, <Lock key="b" size={12} />, <ShieldCheck key="c" size={12} />].map((icon, i) => (
                      <div key={i} className="flex items-center gap-1 text-[8px] font-bold text-slate-400 uppercase tracking-widest">
                        <span className="text-slate-300">{icon}</span>
                        {["SSL", "Verified", "Escrow"][i]}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </motion.div>
          )}

          {step === 2 && (
            <motion.div key="s2" initial={{ opacity: 0, x: 40 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -40 }}
              className="grid grid-cols-1 lg:grid-cols-12 gap-8"
            >
              <div className="lg:col-span-7 space-y-6 min-w-0">
                <div className="bg-white rounded-[1.75rem] sm:rounded-[2.5rem] border border-slate-900/[0.07] p-5 sm:p-8 shadow-card">
                  <h3 className="text-xs font-black text-slate-400 uppercase tracking-widest mb-6 flex items-center gap-2">
                    <Mail size={14} className="text-primary-600" /> Delivery
                  </h3>
                  <p className="text-sm text-slate-600 font-medium leading-relaxed">
                    Your credentials are delivered into the secure vault on your order page — never by email.
                    {email ? <> This order belongs to your account <span className="font-bold text-slate-900">{email}</span>.</> : null}
                  </p>
                </div>

                <div className="bg-white rounded-[1.75rem] sm:rounded-[2.5rem] border border-slate-900/[0.07] p-5 sm:p-8 shadow-card">
                  <h3 className="text-xs font-black text-slate-400 uppercase tracking-widest mb-6 flex items-center gap-2">
                    {isFree
                      ? <><Gift size={14} className="text-primary-600" /> Free Order — No Payment Needed</>
                      : <><Wallet size={14} className="text-primary-600" /> Payment Method</>}
                  </h3>
                  {isFree ? (
                    <div className="bg-emerald-50/80 border border-emerald-100 rounded-3xl p-6">
                      <p className="text-xs font-bold text-emerald-900 leading-relaxed">
                        This order is completely free — the total is $0.00, so there is nothing to pay.
                        No payment and no wallet balance are required. Place the order and delivery starts right away,
                        protected by the same escrow buyer protection as a paid order.
                      </p>
                    </div>
                  ) : (
                  <>
                  <div className="grid grid-cols-1 gap-3">
                    {methods.map(m => (
                      <button
                        key={m.id}
                        disabled={m.disabled}
                        onClick={() => setPaymentMethod(m.id)}
                        className={`flex flex-col items-start gap-1 p-4 rounded-2xl border text-left transition-all ${m.disabled ? "bg-slate-50 border-slate-100 text-slate-300 cursor-not-allowed" : paymentMethod === m.id ? "bg-primary-50 border-primary-300 text-primary-700 ring-1 ring-primary-400/30 shadow-md" : "bg-white border-slate-900/[0.08] shadow-card text-slate-500 hover:border-primary-400/60 hover:shadow-card-hover"}`}
                      >
                        <span className="flex items-center gap-3 text-xs font-bold uppercase tracking-widest">{m.icon} {m.label}</span>
                        {m.note && <span className="text-[9px] font-bold normal-case tracking-normal opacity-70">{m.note}</span>}
                      </button>
                    ))}
                  </div>

                  {paymentMethod === "wallet" && (
                    <div className="mt-6 bg-slate-50/80 border border-slate-900/[0.07] rounded-3xl p-6">
                      {walletBalance === null ? (
                        <p className="text-xs font-bold text-slate-500">Sign in to pay with your store wallet.</p>
                      ) : walletSufficient ? (
                        <p className="text-xs font-bold text-slate-700 leading-relaxed">
                          Your wallet balance is <span className="text-slate-900 font-black">${walletBalance.toFixed(2)}</span> — the full total will be debited and your order paid instantly.
                        </p>
                      ) : (
                        <div className="space-y-3.5">
                          <p className="text-xs font-bold text-red-500 leading-relaxed">
                            Your wallet balance is ${walletBalance.toFixed(2)} — you need{" "}
                            <span className="text-red-600 font-black">${(total - walletBalance).toFixed(2)} more</span> for this order.
                            Add money using any payment method shown on the wallet page and submit your claim — once the
                            store verifies it, your balance is credited and you can come straight back here to pay.
                          </p>
                          <a
                            href={`/dashboard?tab=wallet&returnTo=${encodeURIComponent(`/checkout/${productId}?quantity=${qty}${variantLabel ? `&variant=${encodeURIComponent(variantLabel)}` : ""}`)}`}
                            className="btn-primary inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-2xl text-[11px] font-black uppercase tracking-widest"
                          >
                            <Wallet size={14} /> Add Balance
                          </a>
                        </div>
                      )}
                    </div>
                  )}
                  </>
                  )}
                </div>
              </div>

              <div className="lg:col-span-5 min-w-0">
                <div className="bg-[linear-gradient(180deg,#ffffff_0%,#fbfdfc_100%)] rounded-[1.75rem] sm:rounded-[2.5rem] border border-slate-900/[0.07] p-5 sm:p-8 shadow-panel lg:sticky lg:top-24 space-y-6 tabular-nums">
                  <h3 className="text-xs font-black text-slate-400 uppercase tracking-widest">Order Total</h3>
                  <div className="flex justify-between items-end">
                    <span className="text-sm font-black text-slate-900">Total</span>
                    <span className="text-3xl font-black text-primary-600 tracking-tight tabular-nums">${total.toFixed(2)}</span>
                  </div>
                  {/* Delivery promise on the payment step too — same
                      single source as the review step and the PDP, so
                      "Manual" never silently disappears before paying. */}
                  <div className="bg-slate-50/80 border border-slate-900/[0.07] rounded-2xl px-4 py-3.5">
                    <span className={`inline-block text-[10px] font-black uppercase tracking-widest px-2.5 py-1 rounded-lg border ${info.auto ? "text-emerald-600 bg-emerald-50 border-emerald-100" : "text-amber-600 bg-amber-50 border-amber-100"}`}>
                      {info.label}
                    </span>
                    <p className="mt-2 text-[12px] font-medium text-slate-600 leading-relaxed">{info.line}</p>
                    {etaText && (
                      <p className="mt-1.5 flex items-center gap-1.5 text-[12px] font-bold text-slate-500">
                        <Clock size={13} className="text-primary-600" /> {etaText}
                      </p>
                    )}
                  </div>
                  {/* Escrow microcopy at the point of decision (premium
                      redesign spec 4.4, G2G/Z2U pattern): the promise sits
                      directly above the Pay button, not on a marketing
                      page the buyer may never have read. */}
                  <p className="flex items-start gap-1.5 text-[11px] font-semibold text-slate-500 leading-relaxed">
                    <ShieldCheck size={14} className="text-primary-600 shrink-0 mt-px" />
                    Your payment is held in escrow until you confirm delivery.
                  </p>
                  <button
                    disabled={processing || outOfStock}
                    onClick={handlePlaceOrder}
                    className="btn-primary w-full py-5 text-xs font-black uppercase tracking-widest rounded-2xl flex items-center justify-center gap-3 disabled:opacity-60 disabled:cursor-not-allowed"
                  >
                    {processing ? <><Loader2 size={18} className="animate-spin" /> Processing...</> : isFree ? <><Gift size={18} /> Place Free Order</> : <><Wallet size={18} /> Pay from Wallet</>}
                  </button>
                  <button onClick={() => setStep(1)} className="w-full py-3.5 min-h-[44px] text-[10px] font-black uppercase tracking-widest text-slate-400 hover:text-slate-700 transition-colors">
                    ← Back to Review
                  </button>
                  <p className="text-[9px] text-slate-400 text-center leading-relaxed">
                    By confirming you agree to our Terms and Buyer Protection policy.
                  </p>
                </div>
              </div>
            </motion.div>
          )}

          {step === 3 && (
            <motion.div key="s3" initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }}
              className="flex flex-col items-center justify-center py-20 text-center"
            >
              <motion.div
                initial={{ scale: 0 }}
                animate={{ scale: 1 }}
                transition={{ type: "spring", stiffness: 300, damping: 20 }}
                className="w-24 h-24 rounded-full bg-gradient-to-br from-primary-400 to-teal-500 flex items-center justify-center shadow-cta mb-6"
              >
                <CheckCircle size={48} className="text-white" />
              </motion.div>
              <h2 className="text-3xl font-display font-bold text-slate-900 mb-2">Order Placed!</h2>
              <p className="text-slate-500 text-sm mb-4 max-w-md">
                {placedFree
                  ? `Your free order is confirmed — no payment was taken. Redirecting to your order — ${info.paidNote}`
                  : paidViaWallet
                    ? `Paid from your wallet. Redirecting to your order — ${info.paidNote}`
                    : "Redirecting to your order — you can complete payment there."}
              </p>
              <div className="flex items-center gap-2 text-[10px] font-black text-primary-600 uppercase tracking-widest">
                <Loader2 size={14} className="animate-spin" /> Redirecting...
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Mobile sticky pay bar (premium redesign spec 4.4): steps 1–2
          keep the total and the primary action in thumb reach, in the
          same floating-pill language as the product page's buy bar —
          the tab bar steps aside on /checkout/*, so this bar owns the
          bottom of the screen. The spacer keeps the page end clear of
          the fixed bar. Desktop keeps the in-page buttons only. */}
      {step < 3 && !outOfStock && (
        <>
          <div className="h-32 lg:hidden" aria-hidden="true" />
          <div className="fixed inset-x-4 bottom-4 z-40 lg:hidden rounded-[1.75rem] border border-white/60 bg-white/90 backdrop-blur-md px-5 py-3.5 shadow-popover">
            {step === 2 && (
              <p className="mb-2.5 flex items-center justify-center gap-1.5 text-center text-[11px] font-semibold text-slate-500 leading-snug">
                <ShieldCheck size={13} className="text-primary-600 shrink-0" />
                Held in escrow until you confirm delivery.
              </p>
            )}
            <div className="flex items-center gap-3">
              <div className="min-w-0 shrink-0">
                <div className="text-[9px] font-bold uppercase tracking-[0.18em] text-slate-400 leading-none">Total</div>
                <div className="font-display text-xl font-bold text-slate-900 leading-tight tabular-nums">${total.toFixed(2)}</div>
              </div>
              {step === 1 ? (
                <button
                  onClick={continueToPayment}
                  className="btn-primary flex-1 h-12 rounded-2xl flex items-center justify-center gap-2 text-[12px] font-bold uppercase tracking-widest"
                >
                  {isFree ? <>Continue — Free Order <ChevronRight size={16} /></> : <>Continue to Payment <ChevronRight size={16} /></>}
                </button>
              ) : !isFree && walletBalance !== null && !walletSufficient ? (
                <a
                  href={`/dashboard?tab=wallet&returnTo=${encodeURIComponent(`/checkout/${productId}?quantity=${qty}${variantLabel ? `&variant=${encodeURIComponent(variantLabel)}` : ""}`)}`}
                  className="btn-primary flex-1 h-12 rounded-2xl flex items-center justify-center gap-2 text-[12px] font-bold uppercase tracking-widest"
                >
                  <Wallet size={16} /> Add Balance
                </a>
              ) : (
                <button
                  disabled={processing}
                  onClick={handlePlaceOrder}
                  className="btn-primary flex-1 h-12 rounded-2xl flex items-center justify-center gap-2 text-[12px] font-bold uppercase tracking-widest disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  {processing ? <><Loader2 size={16} className="animate-spin" /> Processing...</> : isFree ? <><Gift size={16} /> Place Free Order</> : <><Wallet size={16} /> Pay ${total.toFixed(2)}</>}
                </button>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
