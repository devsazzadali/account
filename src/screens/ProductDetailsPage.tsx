"use client";

import React, { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import {
  ShoppingCart, Zap, Clock, Star, Check,
  MessageSquare, Share2, ChevronRight, Shield, ShieldCheck, BadgeCheck, AlertCircle, Plus, Minus
} from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { db } from "../lib/dbclient";
import { auth } from "../lib/auth-client";
import { SellerTrustCard, DeliveryTimeline, TrustBadges } from "../components/ProductTrustSystem";
import { deliveryInfo, etaLine } from "../lib/fulfilment";

/** WS7-3: imported descriptions carry an "Instantly Delivery" claim
 *  line — no product in this store is delivered instantly, so claim
 *  lines are stripped at render; the delivery box beside the
 *  description states the product's real fulfilment type. */
function stripInstantClaims(text: string): string {
  return text
    .split("\n")
    .filter((line) => !(/instant/i.test(line) && /deliver/i.test(line)))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
import { StoreClosedBanner } from "../components/StoreClosedBanner";
import { PageLoader } from "../components/SkeletonUI";
import { ProductImage } from "../components/ProductImage";
import { ProductCard, toFeaturedItem } from "../components/MainContent";
import type { StoreProduct } from "../lib/store-types";

interface Product {
  id: string;
  title: string;
  /** REAL units sold in this store (server-computed from paid orders).
   *  The stat renders only when this is a known number > 0 — never
   *  from the imported `sold` column. */
  salesCount?: number;
  price: number;
  image: string;
  badge: string;
  description: string;
  stock: number;
  category?: string;
  // Z2U alignment P2 (optional — older payloads may lack them).
  deliveryEtaHours?: number | null;
  minQuantity?: number;
  specs?: { key: string; label: string; value: string }[];
  variants?: { label: string; priceDelta: number; stock?: number | null }[];
  // Fulfilment types (camelCase from the server page, snake_case from
  // the client-fetch fallback — both read below).
  fulfilmentType?: string;
  fulfilment_type?: string;
  warrantyDays?: number | null;
  warranty_days?: number | null;
}

export function ProductDetailsPage({
  initialProduct,
  rating: ratingProp,
  faqs = [],
  related = [],
  storeStats,
}: {
  /** Server-rendered product from Prisma (SEO port). When provided, the
   *  screen renders it immediately — including in the SSR HTML — and the
   *  legacy client fetch is skipped. */
  initialProduct?: Product | null;
  /** REAL review aggregate from the reviews table (server-computed).
   *  Null = the product has no reviews and no rating is shown. */
  rating?: { count: number; average: number } | null;
  /** FAQ entries stored on the product's category (admin data). The
   *  FAQ tab renders only when this is non-empty. */
  faqs?: { q: string; a: string }[];
  /** Same-category products for the Related Items rail (server page
   *  derives them from the real catalog; empty = no rail). */
  related?: StoreProduct[];
  /** Public store stats computed server-side (problem hunt M10) so
   *  the SellerTrustCard's first render carries the real figures
   *  instead of "—" placeholders. */
  storeStats?: import("../lib/store-stats").PublicStoreStats | null;
} = {}) {
  const params = useParams();
  const router = useRouter();
  const id = Array.isArray(params.id) ? params.id[0] : params.id;

  // F-13: "Contact Seller" opens the Communication Desk — signed-in
  // users go straight to their support thread; signed-out visitors go
  // to login with a next= that returns them to the desk afterwards.
  const handleContactSeller = async () => {
    const desk = "/dashboard?tab=messages";
    const { data: { session } } = await auth.getSession();
    if (session?.user) router.push(desk);
    else router.push(`/login?next=${encodeURIComponent(desk)}`);
  };
  const [product, setProduct] = useState<Product | null>(
    initialProduct ?? null,
  );
  // Buyer's real wallet balance for the buy card's balance line (the
  // same /api/wallet read the header chip uses). Stays null for
  // signed-out visitors — the line simply doesn't render.
  const [walletBalance, setWalletBalance] = useState<number | null>(null);
  // WS7-4: the sticky bar's "Total" must be the number checkout will
  // actually charge — product price plus the configured service fee
  // (same /api/payments/config source checkout reads; fee is 0 unless
  // an admin sets one, and never applies to a $0 merchandise total).
  const [serviceFee, setServiceFee] = useState(0);
  useEffect(() => {
    let cancelled = false;
    fetch("/api/payments/config")
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (!cancelled && j) setServiceFee(Number(j.service_fee) || 0);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);
  useEffect(() => {
    let cancelled = false;
    auth.getSession().then(({ data: { session } }) => {
      if (!session?.user || cancelled) return;
      fetch("/api/wallet", { credentials: "same-origin" })
        .then((r) => (r.ok ? r.json() : null))
        .then((j) => {
          if (!cancelled && j) setWalletBalance(Number(j.wallet?.balance ?? j.balance) || 0);
        })
        .catch(() => {});
    });
    return () => {
      cancelled = true;
    };
  }, []);
  const [loading, setLoading] = useState(!initialProduct);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [quantity, setQuantity] = useState(1);
  const [activeTab, setActiveTab] = useState("details");
  const [reviews, setReviews] = useState<any[]>([]);
  const [variantLabel, setVariantLabel] = useState("");

  useEffect(() => {
    if (!id) return;
    db.from("reviews").select("*").eq("product_id", id).order("created_at", { ascending: false }).limit(20)
      .then(({ data }: any) => setReviews(data || []));
  }, [id]);

  // Reviews are written from the completed order (P3) — the open
  // product-page form is gone; see the note under the review list.

  useEffect(() => {
    async function fetchProduct() {
        try {
            setLoading(true);
            const { data, error } = await db
                .from('products')
                .select('*')
                .eq('id', id)
                .single();

            if (error) throw error;
            setProduct(data);
        } catch (err: any) {
            console.error("Fetch error:", err.message);
            setError(err.message);
        } finally {
            setLoading(false);
        }
    }
    if (id && !initialProduct) fetchProduct();
  }, [id, initialProduct]);

  const handleCopyLink = () => {
    navigator.clipboard.writeText(window.location.href);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  // Variants / quantity rules (P2): the selected variant adjusts the
  // unit price and may cap stock; quantity never goes below the
  // product's minimum order quantity.
  const variants = Array.isArray(product?.variants) ? product.variants : [];
  const activeVariant = variants.find((v) => v.label === variantLabel) || variants[0] || null;
  const unitPrice = (product?.price || 0) + (activeVariant ? Number(activeVariant.priceDelta) || 0 : 0);
  const minQty = Math.max(1, product?.minQuantity || 1);
  const fulfilment = product?.fulfilmentType || product?.fulfilment_type || "manual";
  // F-27: every delivery claim on this page derives from this one value.
  const dInfo = deliveryInfo(fulfilment);
  const warrantyDays = product?.warrantyDays ?? product?.warranty_days ?? null;
  const stockCap = activeVariant && activeVariant.stock != null ? Number(activeVariant.stock) : (product?.stock || 0);
  const qty = Math.min(Math.max(quantity, minQty), Math.max(stockCap, minQty));

  // Rating shown under the title: the server aggregate when the page
  // supplied one; on the legacy client-fetch path, the aggregate of
  // the reviews this screen already loaded. No reviews → no rating.
  const ratingAgg =
    ratingProp !== undefined
      ? ratingProp
      : reviews.length > 0
        ? {
            count: reviews.length,
            average:
              reviews.reduce((acc, r) => acc + (Number(r.rating) || 0), 0) / reviews.length,
          }
        : null;

  // Tab set (reference design): Details / Specifications / Reviews /
  // FAQ — a tab exists only when its real content does.
  const hasSpecs =
    (product?.specs?.length ?? 0) > 0 ||
    (product?.description?.includes("--- Properties ---") ?? false);
  const tabs: { id: string; label: string }[] = [
    { id: "details", label: "Details" },
    ...(hasSpecs ? [{ id: "specs", label: "Specifications" }] : []),
    // The count comes from the reviews actually loaded for THIS
    // product; if the client fetch returns nothing but the server
    // aggregate knows reviews exist, the aggregate count wins — the
    // heading must never read (0) on a product that has reviews
    // (WS11-F3).
    { id: "reviews", label: `Reviews (${Math.max(reviews.length, ratingProp?.count ?? 0)})` },
    ...(faqs.length > 0 ? [{ id: "faq", label: "FAQ" }] : []),
  ];

  if (loading) return <PageLoader label="Synchronizing Asset Data..." />;

  if (error || !product) {
      return (
          <div className="min-h-screen flex flex-col items-center justify-center p-6 text-center">
              <AlertCircle size={48} className="text-red-500 mb-4" />
              <h2 className="text-2xl font-bold text-slate-900 mb-2">Asset Not Found</h2>
              <p className="text-slate-400 text-sm mb-8">The digital asset protocol you are looking for has been moved or delisted.</p>
              <Link href="/" className="px-8 py-4 bg-white border border-slate-200 rounded-2xl text-xs font-bold uppercase tracking-widest hover:bg-slate-50 transition-all shadow-sm">Return to Hub</Link>
          </div>
      );
  }

  return (
    <div className="min-h-screen text-slate-900 font-sans pb-20">
      {/* Breadcrumbs */}
      <div className="border-b border-slate-900/[0.07] bg-white/75 backdrop-blur-md sticky top-16 z-30 shadow-header">
          <div className="container mx-auto px-4 py-4 flex items-center gap-2 text-[10px] font-bold text-slate-400 uppercase tracking-widest">
              <Link href="/" className="hover:text-primary-600 transition-colors py-1">Store</Link>
              <ChevronRight size={12} />
              <span className="text-primary-600">{product.category || "Digital Accounts"}</span>
              <ChevronRight size={12} />
              <span className="truncate max-w-[200px] text-slate-900">{product.title}</span>
          </div>
      </div>

      <StoreClosedBanner />

      <div className="container mx-auto px-4 pt-6 lg:pt-12">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-12">
          
          {/* Left Column: Visuals */}
          <div className="contents lg:block lg:col-span-7 lg:space-y-6">
            <div className="order-1 flex flex-col gap-3">
              <motion.div
                  initial={{ opacity: 0, scale: 0.95 }}
                  animate={{ opacity: 1, scale: 1 }}
                  className="relative rounded-[1.25rem] sm:rounded-[1.5rem] overflow-hidden border border-slate-900/[0.07] ring-1 ring-slate-900/[0.04] bg-white aspect-[4/3] group shadow-panel"
              >
                <ProductImage src={product.image} alt={product.title} className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-105" />
                

                <div className="absolute top-4 left-4 sm:top-6 sm:left-6">
                  <span className="bg-primary-600 text-white px-4 py-1.5 rounded-full text-[10px] font-bold uppercase tracking-widest">
                      {product.badge || "Verified"}
                  </span>
                </div>
              </motion.div>

              {/* Trust chips live BELOW the artwork now. As overlays they
                  sat on top of the cover art's own lettering (the covers
                  are branded graphics with centred text), so the pills
                  read as clutter colliding with the picture. As a quiet
                  chip row under the gallery they frame it instead. */}
              <div className="flex flex-wrap items-center gap-2 sm:gap-3">
                 <div className="bg-white/90 backdrop-blur border border-slate-900/[0.07] rounded-xl px-3.5 py-2.5 flex items-center gap-2 text-[10px] font-bold uppercase tracking-widest text-slate-700 shadow-card">
                    {dInfo.type === "instant" ? <Zap size={14} className="text-primary-600 fill-current" /> : <Clock size={14} className="text-amber-600" />}
                    {dInfo.label}
                 </div>
                 <div className="bg-white/90 backdrop-blur border border-slate-900/[0.07] rounded-xl px-3.5 py-2.5 flex items-center gap-2 text-[10px] font-bold uppercase tracking-widest text-slate-700 shadow-card">
                    <ShieldCheck size={14} className="text-blue-600" />
                    Escrow Protected
                 </div>
              </div>
            </div>

            {/* Key Features — a checklist built ONLY from this
                product's real attributes (fulfilment type, ETA,
                warranty) plus the store-wide escrow policy. Nothing
                here is invented copy about the product. */}
            <div className="order-3 bg-white rounded-[1.75rem] sm:rounded-[2.5rem] p-5 sm:p-8 border border-slate-900/[0.07] shadow-card">
                <h3 className="text-sm font-bold text-slate-900 uppercase tracking-widest mb-5">Key Features</h3>
                <ul className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-4">
                    <li className="flex items-start gap-3">
                        <span className="w-6 h-6 rounded-full bg-primary-100 text-primary-700 flex items-center justify-center shrink-0 mt-0.5"><Check size={13} strokeWidth={3} /></span>
                        <span>
                            <span className="block text-sm font-bold text-slate-900">{dInfo.label}</span>
                            <span className="block text-[13px] text-slate-500 leading-snug mt-0.5">{dInfo.line}</span>
                        </span>
                    </li>
                    <li className="flex items-start gap-3">
                        <span className="w-6 h-6 rounded-full bg-primary-100 text-primary-700 flex items-center justify-center shrink-0 mt-0.5"><Check size={13} strokeWidth={3} /></span>
                        <span>
                            <span className="block text-sm font-bold text-slate-900">Escrow Protected</span>
                            <span className="block text-[13px] text-slate-500 leading-snug mt-0.5">Your payment is held in escrow and released 3 days after delivery — or earlier when you confirm receipt</span>
                        </span>
                    </li>
                    {etaLine(product.deliveryEtaHours) ? (
                        <li className="flex items-start gap-3">
                            <span className="w-6 h-6 rounded-full bg-primary-100 text-primary-700 flex items-center justify-center shrink-0 mt-0.5"><Check size={13} strokeWidth={3} /></span>
                            <span>
                                <span className="block text-sm font-bold text-slate-900">Delivery ETA</span>
                                <span className="block text-[13px] text-slate-500 leading-snug mt-0.5">{etaLine(product.deliveryEtaHours)}</span>
                            </span>
                        </li>
                    ) : null}
                    {warrantyDays ? (
                        <li className="flex items-start gap-3">
                            <span className="w-6 h-6 rounded-full bg-primary-100 text-primary-700 flex items-center justify-center shrink-0 mt-0.5"><Check size={13} strokeWidth={3} /></span>
                            <span>
                                <span className="block text-sm font-bold text-slate-900">{warrantyDays}-Day Warranty</span>
                                <span className="block text-[13px] text-slate-500 leading-snug mt-0.5">Covered by the store's warranty for this listing</span>
                            </span>
                        </li>
                    ) : null}
                </ul>
            </div>

            {/* Tabs — Details / Specifications / Reviews / FAQ
                (reference design). Specifications and FAQ tabs exist
                only when the product/category actually carries that
                data; Reviews carries the real review list. */}
            <div className="order-4 bg-white rounded-[1.75rem] sm:rounded-[2.5rem] p-5 sm:p-8 border border-slate-900/[0.07] min-h-[300px] shadow-card">
                <div className="flex gap-5 sm:gap-8 border-b border-slate-100 mb-8 overflow-x-auto scrollbar-hide">
                    {tabs.map((tab) => (
                        <button
                            key={tab.id}
                            onClick={() => setActiveTab(tab.id)}
                            className={`pb-4 pt-3.5 text-xs font-bold uppercase tracking-[0.2em] relative transition-colors whitespace-nowrap shrink-0 ${
                                activeTab === tab.id ? "text-primary-600" : "text-slate-400 hover:text-slate-900"
                            }`}
                        >
                            {tab.label}
                            {activeTab === tab.id && (
                                <motion.div layoutId="tabLine" className="absolute bottom-0 left-0 right-0 h-0.5 bg-primary-600 shadow-[0_0_10px_rgba(20,184,166,0.3)]" />
                            )}
                        </button>
                    ))}
                </div>

                <AnimatePresence mode="wait">
                    <motion.div
                        key={activeTab}
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -10 }}
                        transition={{ duration: 0.3 }}
                        className="text-sm text-slate-500 leading-relaxed font-medium"
                    >
                        {activeTab === "details" && (
                            <div className="space-y-6">
                                <p className="text-slate-700 text-base sm:text-lg font-medium whitespace-pre-wrap">
                                    {product.description ? stripInstantClaims(product.description.split('--- Properties ---')[0]) || "Detailed digital asset specification is currently being synchronized." : "Detailed digital asset specification is currently being synchronized."}
                                </p>
                                <div className="p-6 sm:p-8 bg-primary-50 rounded-3xl border border-primary-100">
                                    <h4 className="text-slate-900 font-bold mb-4 flex items-center gap-2">
                                        {dInfo.type === "instant" ? <Zap size={18} className="text-primary-600" /> : <Clock size={18} className="text-amber-600" />}
                                        {dInfo.tabTitle}
                                    </h4>
                                    <p className="text-slate-600">{dInfo.tabCopy}</p>
                                </div>
                                <div className="p-6 bg-teal-50/70 rounded-3xl border border-teal-100 flex items-start gap-4">
                                    <Shield size={24} className="text-teal-600 shrink-0" />
                                    <div>
                                        <h4 className="text-slate-900 font-bold mb-1">Buyer Protection</h4>
                                        <p className="text-xs text-slate-600">Covered by the store's Buyer Protection: if the delivered credentials don't work, open a dispute on your order page and the store will replace the item or refund you to your wallet. See the Buyer Protection page for the full policy.</p>
                                    </div>
                                </div>
                            </div>
                        )}
                        {activeTab === "specs" && (
                            <div className="space-y-6">
                                {/* Specification list (P2): real per-category
                                    spec values first; the legacy description
                                    "--- Properties ---" block still renders
                                    for older listings. No invented claims. */}
                                {product.specs && product.specs.length > 0 ? (
                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                        {product.specs.map((s) => (
                                            <div key={s.key} className="flex items-center justify-between gap-3 p-4 bg-slate-50/80 rounded-2xl border border-slate-900/[0.05] shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
                                                <span className="text-slate-400 text-[11px] font-black uppercase tracking-widest">{s.label}</span>
                                                <span className="text-slate-900 text-xs font-bold text-right">{s.value}</span>
                                            </div>
                                        ))}
                                    </div>
                                ) : product.description?.includes('--- Properties ---') ? (
                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                        {product.description.split('--- Properties ---')[1].trim().split('\n').filter(Boolean).map((prop, i) => (
                                            <div key={i} className="flex items-center gap-3 p-4 bg-slate-50/80 rounded-2xl border border-slate-900/[0.05] shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
                                                <BadgeCheck size={18} className="text-primary-600 shrink-0" />
                                                <span className="text-slate-900 text-xs font-bold">{prop.trim()}</span>
                                            </div>
                                        ))}
                                    </div>
                                ) : null}
                            </div>
                        )}
                        {activeTab === "reviews" && (
                            <div>
                                {ratingAgg ? (
                                    <div className="flex items-center gap-2 mb-6">
                                        <span className="flex gap-0.5">
                                            {[1, 2, 3, 4, 5].map((i) => (
                                                <Star key={i} size={15} className={i <= Math.round(ratingAgg.average) ? "text-amber-400 fill-current" : "text-slate-200 fill-current"} />
                                            ))}
                                        </span>
                                        <span className="text-sm font-bold text-slate-900 tabular-nums">{ratingAgg.average.toFixed(1)} out of 5</span>
                                        <span className="text-xs font-semibold text-slate-400">· {ratingAgg.count} {ratingAgg.count === 1 ? "review" : "reviews"}</span>
                                    </div>
                                ) : null}
                                {reviews.length === 0 ? (
                                    <p className="text-sm text-slate-400 font-medium mb-6">No reviews yet — be the first to review this product after your purchase.</p>
                                ) : (
                                    <div className="space-y-4 mb-8">
                                        {reviews.map((r) => (
                                            <div key={r.id} className="p-4 bg-slate-50/80 rounded-2xl border border-slate-900/[0.05]">
                                                <div className="flex items-center justify-between mb-1.5">
                                                    <span className="text-xs font-bold text-slate-900">{r.username || "Customer"}</span>
                                                    <span className="flex items-center gap-0.5">
                                                        {[1, 2, 3, 4, 5].map((i) => (
                                                            <Star key={i} size={11} className={i <= r.rating ? "text-amber-400 fill-current" : "text-slate-300"} />
                                                        ))}
                                                    </span>
                                                </div>
                                                <p className="text-sm text-slate-600 font-medium">{r.comment}</p>
                                                {r.admin_reply && (
                                                    <div className="mt-3 bg-white border border-slate-200 rounded-xl px-3 py-2.5">
                                                        <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest mb-0.5">Store reply</p>
                                                        <p className="text-[13px] text-slate-700 font-medium">{r.admin_reply}</p>
                                                    </div>
                                                )}
                                                <p className="text-[10px] text-slate-400 font-bold uppercase tracking-widest mt-2">{(r.created_at || "").slice(0, 10)}</p>
                                            </div>
                                        ))}
                                    </div>
                                )}
                                <div className="border-t border-slate-100 pt-6">
                                    <p className="text-xs font-bold text-slate-900 uppercase tracking-widest mb-2">Bought this item?</p>
                                    <p className="text-sm text-slate-500 font-medium leading-relaxed">
                                        Reviews are tied to real purchases: once your order is completed, you can rate it — including delivery speed and service — right from the order page.
                                    </p>
                                    <Link href="/dashboard?tab=orders" className="btn-primary inline-block mt-3 px-6 py-3.5 rounded-xl text-[11px] font-black uppercase tracking-widest">
                                        Go to My Orders
                                    </Link>
                                </div>
                            </div>
                        )}
                        {activeTab === "faq" && (
                            <div className="space-y-4">
                                {faqs.map((f, i) => (
                                    <div key={i} className="p-5 bg-slate-50/80 rounded-2xl border border-slate-900/[0.05]">
                                        <h4 className="text-slate-900 font-bold text-sm mb-1.5">{f.q}</h4>
                                        <p className="text-sm text-slate-600 whitespace-pre-wrap">{f.a}</p>
                                    </div>
                                ))}
                            </div>
                        )}
                    </motion.div>
                </AnimatePresence>
            </div>
          </div>

          {/* Right Column: Order Panel */}
          <div className="contents lg:block lg:col-span-5 lg:space-y-6">
            <div className="order-2 bg-white rounded-[1.75rem] sm:rounded-[2.5rem] p-6 sm:p-8 xl:p-10 border border-slate-900/[0.07] relative overflow-hidden shadow-panel">
              <div className="absolute top-0 inset-x-0 h-1.5 bg-gradient-to-r from-primary-500 via-emerald-400 to-teal-400"></div>
              <div className="absolute -top-10 -right-10 w-40 h-40 bg-primary-500/[0.07] blur-[60px] rounded-full"></div>
              
              <div className="relative z-10">
                <h1 className="text-2xl sm:text-3xl font-display font-bold text-slate-900 mb-3 leading-tight">{product.title}</h1>

                {/* Real review aggregate — stars, average and count all
                    come from the reviews table; no reviews, no row. */}
                {ratingAgg ? (
                    <div className="flex items-center gap-2 mb-4">
                        <span className="flex gap-0.5">
                            {[1, 2, 3, 4, 5].map((i) => (
                                <Star key={i} size={15} className={i <= Math.round(ratingAgg.average) ? "text-amber-400 fill-current" : "text-slate-200 fill-current"} />
                            ))}
                        </span>
                        <span className="text-sm font-bold text-slate-900 tabular-nums">{ratingAgg.average.toFixed(1)}</span>
                        <span className="text-xs font-semibold text-slate-400">({ratingAgg.count} {ratingAgg.count === 1 ? "review" : "reviews"})</span>
                    </div>
                ) : null}

                {(product.salesCount ?? 0) > 0 && (
                <div className="flex items-center gap-6 mb-6 pb-6 border-b border-slate-100">
                    <div className="flex items-center gap-2">
                        <ShoppingCart size={14} className="text-primary-600" />
                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">{product.salesCount} sold</span>
                    </div>
                </div>
                )}

                <div className="mb-6">
                    <div className="flex items-baseline gap-2">
                        <span className="text-4xl font-display font-bold text-ink tabular-nums">${unitPrice.toFixed(2)}</span>
                        <span className="text-slate-400 text-xs font-bold uppercase">USD · One-time purchase</span>
                    </div>
                    {/* Offer meta block (premium redesign spec 4.3):
                        the offer's facts as one quiet divided list —
                        type, delivery (F-27: every delivery statement
                        derives from dInfo), warranty — instead of loose
                        lines and a floating chip. */}
                    <dl className="mt-4 divide-y divide-slate-100 border-y border-slate-100 text-[13px]">
                        <div className="flex items-center justify-between gap-4 py-2.5">
                            <dt className="font-semibold text-slate-400">Type</dt>
                            <dd className="font-bold text-slate-700">{product.category === "Streaming" ? "Subscription" : "Account"}</dd>
                        </div>
                        <div className="flex items-center justify-between gap-4 py-2.5">
                            <dt className="font-semibold text-slate-400">Delivery</dt>
                            <dd className="font-bold text-slate-700 text-right">
                                {dInfo.label}
                                {etaLine(product.deliveryEtaHours) ? <span className="text-slate-500 font-semibold"> · {etaLine(product.deliveryEtaHours)}</span> : null}
                            </dd>
                        </div>
                        {warrantyDays ? (
                            <div className="flex items-center justify-between gap-4 py-2.5">
                                <dt className="font-semibold text-slate-400">Warranty</dt>
                                <dd className="font-bold text-emerald-700 flex items-center gap-1.5">
                                    <ShieldCheck size={13} /> {`${warrantyDays}-day warranty`}
                                </dd>
                            </div>
                        ) : null}
                    </dl>
                    <p className="mt-3 text-[12px] font-semibold text-slate-500 leading-relaxed">{dInfo.line}</p>
                </div>

                {/* Variant selector (P2) — the reference design's
                    option pills: the selected option carries the
                    deep-green gradient fill. (No product in the current
                    catalog defines variants — durations are separate
                    listings — so this renders only when real variant
                    data exists.) */}
                {variants.length > 0 && (
                    <div className="mb-6">
                        <div className="text-[10px] text-slate-400 font-bold uppercase tracking-[0.3em] mb-2.5">Option</div>
                        <div className="flex flex-wrap gap-2">
                            {variants.map((v) => {
                                const active = (activeVariant?.label || "") === v.label;
                                const p = product.price + (Number(v.priceDelta) || 0);
                                return (
                                    <button
                                        key={v.label}
                                        onClick={() => { setVariantLabel(v.label); setQuantity(minQty); }}
                                        className={`px-4 py-2.5 rounded-full border text-xs font-bold transition-all active:scale-95 ${active ? "bg-gradient-to-b from-primary-500 to-primary-700 text-white border-transparent shadow-cta" : "bg-white border-slate-200 text-slate-600 hover:border-primary-300 hover:text-primary-700"}`}
                                    >
                                        {v.label} · ${p.toFixed(2)}
                                        {v.stock != null && v.stock <= 0 ? " · sold out" : ""}
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                )}

                {/* Stock line — honest availability (WS2-F8): the
                    catalog's stock column carries an imported
                    placeholder (999 on most listings) that is NOT a
                    counted inventory, so an exact number is printed
                    only when it is small enough to be a real, checkable
                    count (≤20 — where "only a few left" matters). Above
                    that the honest state is simply "In stock". */}
                <div className="mb-6 flex items-center gap-2">
                    {stockCap > 0 ? (
                        <>
                            <span className={`w-2 h-2 rounded-full ${stockCap <= 2 ? "bg-red-500" : stockCap <= 5 ? "bg-amber-500" : "bg-primary-500"} animate-pulse`} />
                            <span className="text-[13px] font-semibold text-slate-600">
                                {stockCap <= 20 ? (
                                    <>In stock · <span className="text-slate-900 font-bold tabular-nums">{stockCap} available</span></>
                                ) : (
                                    "In stock"
                                )}
                            </span>
                        </>
                    ) : (
                        <>
                            <span className="w-2 h-2 rounded-full bg-slate-300" />
                            <span className="text-[13px] font-semibold text-slate-400">Out of stock</span>
                        </>
                    )}
                </div>

                <div className="space-y-4 mb-6">
                    <div className="flex items-center justify-between p-4 bg-white rounded-2xl border border-slate-900/[0.08] shadow-[inset_0_1px_3px_rgba(15,23,42,0.05)]">
                        <span className="text-xs font-bold text-slate-400 uppercase tracking-widest">Quantity{minQty > 1 ? ` (min ${minQty})` : ""}</span>
                        <div className="flex items-center gap-4">
                            <button onClick={() => setQuantity(Math.max(minQty, qty - 1))} aria-label="Decrease quantity" className="w-11 h-11 flex items-center justify-center rounded-full text-slate-400 hover:text-primary-700 hover:bg-primary-50 transition-colors"><Minus size={16} /></button>
                            <span className="text-lg font-bold text-slate-900 w-6 text-center">{qty}</span>
                            <button onClick={() => setQuantity(Math.min(stockCap || minQty, qty + 1))} aria-label="Increase quantity" className="w-11 h-11 flex items-center justify-center rounded-full text-slate-400 hover:text-primary-700 hover:bg-primary-50 transition-colors"><Plus size={16} /></button>
                        </div>
                    </div>
                </div>

                {/* Account-handling note (spec 4.3): account products
                    are shared credentials, not codes — the one warning
                    a buyer must see BEFORE paying, in the buy box.
                    Service products are set up by the store instead, so
                    the note does not apply to them. */}
                {fulfilment !== "service" && stockCap > 0 && (
                    <div className="mb-6 flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3.5">
                        <AlertCircle size={17} className="text-amber-600 shrink-0 mt-0.5" />
                        <p className="text-[12.5px] font-semibold text-amber-800 leading-relaxed">
                            This is an account, not a code. Login details are delivered to your order vault after payment — please don&apos;t change the account&apos;s email or password unless the description says you may.
                        </p>
                    </div>
                )}

                <div className="flex flex-col gap-4 mb-6">
                    {stockCap <= 0 ? (
                        <span className="w-full bg-slate-100 text-slate-400 font-bold py-5 rounded-2xl flex items-center justify-center gap-3 text-sm uppercase tracking-widest cursor-not-allowed">
                            Out of Stock
                        </span>
                    ) : (
                        <Link
                            href={`/checkout/${product.id}?quantity=${qty}${activeVariant ? `&variant=${encodeURIComponent(activeVariant.label)}` : ""}`}
                            className="btn-primary w-full font-bold py-5 rounded-2xl flex items-center justify-center gap-3 text-sm uppercase tracking-widest"
                        >
                            <Zap size={20} fill="currentColor" />
                            Buy Now — ${(unitPrice * qty).toFixed(2)}
                        </Link>
                    )}
                    <div className="grid grid-cols-2 gap-4">
                         <button
                            type="button"
                            onClick={handleContactSeller}
                            className="btn-secondary flex items-center justify-center gap-2 py-4 rounded-2xl text-[10px] font-bold uppercase tracking-widest"
                         >
                            <MessageSquare size={16} /> Contact Store
                         </button>
                         <button 
                            onClick={handleCopyLink}
                            className="btn-secondary flex items-center justify-center gap-2 py-4 rounded-2xl text-[10px] font-bold uppercase tracking-widest"
                         >
                            {copied ? <Check size={16} className="text-green-500" /> : <Share2 size={16} />} 
                            {copied ? "Copied!" : "Share"}
                         </button>
                    </div>
                </div>

                {/* Wallet balance line (reference design) — the signed-in
                    buyer's REAL balance from /api/wallet; signed-out
                    visitors never see a balance line. */}
                {walletBalance !== null && (
                    <div className="mb-5 -mt-1 flex items-center justify-center gap-2 text-[13px] font-medium text-slate-500">
                        <span>Your wallet balance: <span className="font-bold text-slate-900 tabular-nums">${walletBalance.toFixed(2)}</span></span>
                        <Link href="/dashboard?tab=wallet" className="font-bold text-primary-600 hover:text-primary-500 transition-colors">Add funds →</Link>
                    </div>
                )}
                <p className="mb-6 text-center text-[11px] font-semibold text-slate-400 leading-relaxed">
                    Protected by AccountStoreOne Escrow — replacement or wallet refund if the delivered credentials don't work.
                </p>

                {/* Trust Badges */}
                <TrustBadges fulfilmentType={fulfilment} stock={product.stock} />
              </div>
            </div>

            {/* Delivery Timeline */}
            <div className="order-5"><DeliveryTimeline fulfilmentType={fulfilment} /></div>

            {/* Seller Trust Card */}
            <div className="order-6"><SellerTrustCard initialStats={storeStats ?? undefined} /></div>
          </div>
        </div>

        {/* Related items (premium redesign spec 4.3): same-category
            products as the standard card grid — the store's own card
            component, real catalog data from the server page. */}
        {related.length > 0 && (
          <section className="mt-12" aria-label="Related items">
            <h2 className="text-[20px] leading-[26px] font-bold text-ink tracking-tight mb-5">Related Items</h2>
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4 lg:gap-5">
              {related.map((p) => (
                <ProductCard key={p.id} item={toFeaturedItem(p)} />
              ))}
            </div>
          </section>
        )}
      </div>

      {/* Sticky buy bar (WS2-F9/WS9-F6) — price + Buy Now stay one tap
          away at EVERY width while the gallery, reviews and details
          scroll. On desktop it centres as a floating pill instead of
          stretching edge to edge. The spacer keeps the page end clear
          of the fixed bar. */}
      {stockCap > 0 && (
        <>
          <div className="h-28" aria-hidden="true" />
          {/* Floating pill bar (reference design): the tab bar steps
              aside on product pages, so this bar owns the bottom —
              Total on the left, Buy Now filling the rest. */}
          <div className="fixed inset-x-4 bottom-4 z-40 lg:left-1/2 lg:right-auto lg:-translate-x-1/2 lg:w-[min(720px,calc(100vw-2rem))] rounded-[1.75rem] border border-white/60 bg-white/90 backdrop-blur-md px-5 py-3.5 shadow-popover">
            <div className="flex items-center gap-3">
              <div className="min-w-0 shrink-0">
                <div className="text-[9px] font-bold uppercase tracking-[0.18em] text-slate-400 leading-none">Total</div>
                <div className="font-display text-xl font-bold text-slate-900 leading-tight tabular-nums">${(unitPrice * qty + (unitPrice * qty > 0 ? serviceFee : 0)).toFixed(2)}</div>
                {serviceFee > 0 && unitPrice * qty > 0 && (
                  <div className="text-[9px] font-semibold text-slate-400 leading-none mt-0.5">incl. ${serviceFee.toFixed(2)} service fee</div>
                )}
              </div>
              <Link
                href={`/checkout/${product.id}?quantity=${qty}${activeVariant ? `&variant=${encodeURIComponent(activeVariant.label)}` : ""}`}
                className="btn-primary flex-1 h-12 rounded-2xl flex items-center justify-center gap-2 text-[12px] font-bold uppercase tracking-widest"
              >
                <Zap size={16} fill="currentColor" /> Buy Now
              </Link>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
