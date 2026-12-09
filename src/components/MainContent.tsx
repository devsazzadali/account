"use client";

import { Search, ThumbsUp, MinusCircle, Zap, Star, TrendingUp, AlertCircle, Check, Briefcase, SlidersHorizontal, ShieldCheck, X, Clock } from "lucide-react";
import { deliveryInfo, etaShort } from "../lib/fulfilment";
import React, { useEffect, useRef, useState, useMemo } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { motion, AnimatePresence } from "framer-motion";
import { db } from "../lib/dbclient";
import { auth } from "../lib/auth-client";
import { ProductImage } from "./ProductImage";

export interface FeaturedItem {
  id: string;
  title: string;
  /** REAL units sold in this store (paid orders) — never the imported
   *  `sold` column. 0 → the card shows no counter. */
  sold: number;
  price: number;
  image: string;
  badge: string;
  category?: string;
  stock?: number;
  /** Real delivery mode from the products table ("instant" | "manual" |
   *  "service") — drives the category view's Delivery Type filter. */
  fulfilmentType?: string;
  /** The product's promised delivery window (products.delivery_eta_hours).
   *  Null/absent → the card shows no delivery-time chip. */
  deliveryEtaHours?: number | null;
  /** Real review aggregate from the reviews table (server data layer
   *  only). Absent/null → the card renders no rating row at all. */
  rating?: { count: number; average: number } | null;
}

/** Star row for a REAL aggregate: filled stars follow the rounded
 *  average, followed by the average and the review count. Renders
 *  nothing when there are no reviews — never an invented rating. */
function RatingRow({ rating, className = "" }: { rating?: { count: number; average: number } | null; className?: string }) {
  if (!rating || rating.count <= 0) return null;
  const filled = Math.round(rating.average);
  return (
    <div className={`flex items-center gap-1.5 ${className}`} aria-label={`Rated ${rating.average.toFixed(1)} out of 5 from ${rating.count} reviews`}>
      <span className="flex gap-0.5">
        {[1, 2, 3, 4, 5].map((i) => (
          <Star key={i} className={`w-3.5 h-3.5 ${i <= filled ? "text-amber-400 fill-current" : "text-slate-200 fill-current"}`} />
        ))}
      </span>
      <span className="text-[11px] font-bold text-slate-700 tabular-nums">{rating.average.toFixed(1)}</span>
      <span className="text-[11px] font-medium text-slate-400">({rating.count} {rating.count === 1 ? "review" : "reviews"})</span>
    </div>
  );
}

export const ProductCard: React.FC<{ item: FeaturedItem }> = ({ item }) => {
    const router = useRouter();

    const handleCardClick = (e: React.MouseEvent) => {
        // Prevent navigation if the user clicked the buy button
        const target = e.target as HTMLElement;
        if (target.closest('button') || target.closest('a')) return;
        router.push(`/product/${item.id}`);
    };

    const outOfStock = item.stock !== undefined && item.stock <= 0;

    return (
    <div
      onClick={handleCardClick}
      className="group relative flex h-full flex-col overflow-hidden rounded-card border border-slate-900/[0.06] bg-white shadow-card transition-all duration-300 hover:-translate-y-1 hover:border-primary-500/40 hover:shadow-card-hover hover:ring-1 hover:ring-primary-500/25 active:scale-[0.99] cursor-pointer"
    >
      {/* Cover — Eneba template (premium redesign, 2026-12-05): square
          1:1 real cover art bleeding to the card edges, platform pill
          top-left, the product's badge pill top-right. Covers are
          served square (or centre-safe) by /api/cover, so the 1:1
          crop never cuts the artwork's subject. */}
      <div className="relative aspect-square w-full shrink-0 overflow-hidden bg-gradient-to-br from-primary-50 to-teal-50">
         <ProductImage
            src={item.image}
            alt={item.title}
            loading="lazy"
            className="h-full w-full object-cover transform transition-transform duration-700 group-hover:scale-[1.05]"
         />

         {item.category && (
            <div className="absolute top-2.5 left-2.5 max-w-[70%] truncate bg-white/95 text-ink text-[10px] px-2.5 py-1 font-bold shadow-sm backdrop-blur z-10 rounded-full uppercase tracking-wider">
                {item.category}
            </div>
         )}
         {item.badge && (
            <div className="absolute top-2.5 right-2.5 bg-primary-600 text-white text-[9px] px-2.5 py-1 font-bold shadow-lg ring-1 ring-white/40 backdrop-blur z-10 rounded-full uppercase tracking-wider">
                {item.badge}
            </div>
         )}
         {outOfStock && (
            <div className="absolute inset-x-0 bottom-0 bg-slate-900/70 text-white text-[10px] font-bold uppercase tracking-widest text-center py-1.5 backdrop-blur-[2px] z-10">
                Out of Stock
            </div>
         )}
      </div>

      {/* Content — the benchmark template and nothing else: title
          (15px, 2-line clamp), the real rating row, the buyer-benefit
          delivery chip, then the price row pinned to the card foot so
          grid rows align. */}
      <div className="flex flex-1 flex-col p-3 sm:p-3.5">
        <h3 className="text-[15px] font-semibold text-ink line-clamp-2 group-hover:text-primary-700 transition-colors leading-5" title={item.title}>
          {item.title}
        </h3>
        {/* Real review aggregate (reviews table) — the row exists only
            when buyers have actually reviewed this product. */}
        <RatingRow rating={item.rating} className="mt-1.5" />
        {/* F-27 + benchmark fix (2026-12-05): the badge states a
            BUYER benefit derived from the product's REAL
            fulfilmentType — "Instant delivery" or "Service". The old
            card also wore an "Auto" badge and a "Manual" badge: both
            name the store's internal fulfilment mechanism, mean
            nothing to a buyer, and read as unfinished scaffolding
            text on the live card. Manual delivery is described on
            the product page, not badged here.
            Z2U parity (2026-12-05): the promised delivery TIME is a
            buyer fact, not a mechanism — Z2U prints it on every
            listing — so a product with a real ETA carries the
            "Delivery: within ~Xh" chip whatever its type. No ETA set
            → no chip; a promise is never invented. */}
        {(() => {
          const d = deliveryInfo(item.fulfilmentType);
          const eta = etaShort(item.deliveryEtaHours);
          if (d.type !== "instant" && d.type !== "service" && !eta) return null;
          return (
            <div className="flex flex-wrap items-center gap-1.5 mt-2">
              {d.type === "instant" && (
                <span className="flex items-center gap-1 text-[10px] font-semibold text-primary-700 bg-primary-50 px-2 py-1 rounded-md border border-primary-100">
                  <Zap className="w-3 h-3 text-primary-500 fill-current" /> Instant delivery
                </span>
              )}
              {d.type === "service" && (
                <span className="flex items-center gap-1 text-[10px] font-semibold text-violet-700 bg-violet-50 px-2 py-1 rounded-md border border-violet-100">
                  <Briefcase className="w-3 h-3 text-violet-500" /> Service
                </span>
              )}
              {eta && (
                <span className="flex items-center gap-1 text-[10px] font-semibold text-slate-600 bg-slate-50 px-2 py-1 rounded-md border border-slate-200">
                  <Clock className="w-3 h-3 text-slate-400" /> {eta}
                </span>
              )}
            </div>
          );
        })()}

        {/* Price row: the figure needs no "Price" label (benchmark
            fix, 2026-12-05 — the label was scaffolding text on the
            live card); the right side carries the offer's real sold
            count as quiet social proof. Pinned to the card foot
            (mt-auto) so prices align across a grid row. Price type is
            the spec's: 17px / 800 / primary, tabular figures. */}
        <div className="mt-auto pt-3 flex items-end justify-between gap-2">
            <div className="text-[17px] font-extrabold text-primary-600 leading-none tabular-nums">
                ${item.price.toFixed(2)}
            </div>
            {item.sold > 0 && (
                <div className="flex items-center gap-1.5 text-slate-400 pb-0.5">
                    <TrendingUp className="w-3.5 h-3.5 text-primary-500" />
                    <span className="text-[11px] font-semibold whitespace-nowrap tabular-nums">{item.sold} sold</span>
                </div>
            )}
        </div>

        {/* Buy Now — desktop only (premium redesign, 2026-12-05): the
            benchmark card template carries nothing below the price row
            on mobile, where the whole card is the tap target and the
            product page's sticky buy bar owns the purchase. There is
            NO quantity stepper on the card (benchmark fix, 2026-12-05):
            a stray "1" on every listing card was scaffolding noise —
            quantity is chosen on the checkout page, which owns it. */}
        {!outOfStock && (
          <div className="mt-3 hidden sm:block relative z-20">
            <Link
              href={`/checkout/${item.id}`}
              className="btn-primary w-full h-11 text-[11px] font-bold uppercase tracking-widest rounded-xl flex items-center justify-center gap-2 group/btn"
            >
              Buy Now
              <Zap className="w-3.5 h-3.5 group-hover/btn:translate-x-1 transition-transform fill-current" />
            </Link>
          </div>
        )}
      </div>
    </div>
  );
};

interface MainContentProps {
  selectedCategory: string;
  setSelectedCategory: (category: string) => void;
  /** Server-rendered data from Prisma (SEO port). When provided, the
   *  component renders it immediately (including in SSR HTML) and skips
   *  the legacy client fetch. When undefined, behaviour is unchanged. */
  initialProducts?: StoreProduct[];
  initialCategories?: StoreCategory[];
  initialReviews?: StoreReview[];
  /** Storefront CMS: per-section visibility + resolved titles, and the
   *  admin-chosen ordering of the homepage sections. */
  sections: StorefrontSettings["sections"];
  sectionOrder: HomeSectionId[];
  /** Shop mode (the /product route): force the catalog view — the
   *  full listing with its header block, sticky toolbar and filters —
   *  even while the "All" category is selected, and skip the home
   *  sections. Category pills still switch categories in place. */
  forceCatalog?: boolean;
}

import { useSearch } from "./SearchContext";
import type {
  StoreProduct,
  StoreCategory,
  StoreReview,
  StorefrontSettings,
  HomeSectionId,
} from "../lib/store-types";

/** Section heading with the design's two-tone treatment: all words but
 *  the last in ink, the last word accented. With the design's default
 *  titles this reproduces the original headings exactly. A spaceless
 *  single-token title ("FeaturedList") is camel-split first, so it can
 *  never render glued (F-21). */
function SplitTitle({ title, accentClassName }: { title: string; accentClassName: string }) {
  let parts = title.trim().split(/\s+/).filter(Boolean);
  if (parts.length <= 1) {
    parts = title
      .trim()
      .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
      .split(/\s+/)
      .filter(Boolean);
  }
  if (parts.length <= 1) return <>{title}</>;
  return (
    <>
      {parts.slice(0, -1).join(" ")}{" "}
      <span className={accentClassName}>{parts[parts.length - 1]}</span>
    </>
  );
}

export function toFeaturedItem(p: StoreProduct): FeaturedItem {
  return {
    id: p.id,
    title: p.title,
    sold: p.salesCount,
    price: p.price,
    image: p.image ?? "",
    badge: p.badge ?? "",
    category: p.category ?? undefined,
    stock: p.stock,
    fulfilmentType: p.fulfilmentType,
    deliveryEtaHours: p.deliveryEtaHours ?? null,
    rating: p.rating ?? null,
  };
}

/** Subscription length in months, parsed from the product title —
 *  the catalog carries durations in titles ("… — 3 Months",
 *  "CapCut Pro 12-Month Account", "1 year"), there is no structured
 *  duration column. Returns null when the title states no duration;
 *  such products appear only under the "All durations" chip. */
function durationMonths(title: string): number | null {
  const m = title.match(/(\d+)\s*-?\s*(months?|years?|yrs?)\b/i);
  if (!m) return null;
  const n = parseInt(m[1], 10);
  return m[2].toLowerCase().startsWith("y") ? n * 12 : n;
}

/** The real delivery modes a product can have (products.fulfilment_type).
 *  The category filter offers these — with live counts — instead of the
 *  old decorative "Account Type" list, which mapped to no data at all. */
const DELIVERY_TYPES = [
  { id: "instant", label: "Instant Delivery" },
  { id: "manual", label: "Order Delivery" },
  { id: "service", label: "Service" },
] as const;

/** Map a Prisma-shaped review onto the shape this component renders. */
function toUiReview(r: StoreReview) {
  return {
    buyer: r.username ?? "Anonymous",
    text: r.comment ?? "",
    date: r.createdAt.slice(0, 10),
    rating: r.rating,
    type: r.rating >= 4 ? "positive" : "negative",
    imported: r.imported ?? false,
  };
}

export function MainContent({
  selectedCategory,
  setSelectedCategory,
  initialProducts,
  initialCategories,
  initialReviews,
  sections,
  sectionOrder,
  forceCatalog = false,
}: MainContentProps) {
  const orderOf = (id: HomeSectionId) => sectionOrder.indexOf(id) + 1;
  // The catalog view normally means "a category is selected". The
  // Shop page forces it for the full catalog too ("All" selected),
  // where the header block titles the view "Shop".
  const inCatalog = forceCatalog || selectedCategory !== "All";
  const catalogTitle = selectedCategory === "All" ? "Shop" : selectedCategory;
  const shopAll = forceCatalog && selectedCategory === "All";
  const { searchQuery, setSearchQuery } = useSearch();
  // Server data only short-circuits the legacy client fetch when it
  // actually contains products; while the Neon products table is still
  // empty (pre data-migration) the component keeps its previous behaviour.
  const hasServerData = (initialProducts?.length ?? 0) > 0;
  const [loading, setLoading] = useState(!hasServerData);
  const [allProducts, setAllProducts] = useState<FeaturedItem[]>(() =>
    (initialProducts ?? []).map(toFeaturedItem),
  );
  const [dbCategories, setDbCategories] = useState<any[]>(
    () => initialCategories ?? [],
  );
  const [dbReviews, setDbReviews] = useState<any[]>(() =>
    (initialReviews ?? []).map(toUiReview),
  );

  // Category-view filters (F-05) — all applied client-side over the
  // products already loaded for the view: name substring, price bounds,
  // delivery-type checkboxes, and the Accounts / Subscriptions tabs.
  const [nameFilter, setNameFilter] = useState("");
  const [priceMin, setPriceMin] = useState("");
  const [priceMax, setPriceMax] = useState("");
  const [deliverySel, setDeliverySel] = useState<string[]>([]);
  const [kindTab, setKindTab] = useState<"accounts" | "subscriptions">("accounts");
  // Mobile category view: the filter column stays collapsed behind the
  // Filters button below md (always visible on md+, where the class
  // swap below is overridden by md:block).
  const [filtersOpen, setFiltersOpen] = useState(false);
  // Home category tiles (redesign spec 4.1): the home shows the top 8
  // tiles; the rest are one tap away behind "View all categories".
  const [showAllCats, setShowAllCats] = useState(false);
  // Category-view sort + duration filter (redesign spec 4.2) — purely
  // client-side over the products already loaded for the view.
  const [sortBy, setSortBy] = useState<"featured" | "price-asc" | "price-desc" | "sold" | "rating">("featured");
  const [durationSel, setDurationSel] = useState<number | null>(null);
  // Reviews paging (F-23): reveal loaded reviews in steps; the button
  // disappears once everything loaded is on screen.
  const [reviewsShown, setReviewsShown] = useState(4);
  // Catalog paging (problem hunt M9, 2026-12-09): the shop/catalog
  // grid renders in steps of 48 cards instead of the whole catalog at
  // once — the full-catalog render made /product a ~730 KB document.
  // Filtering/sorting still operate over the full loaded list; only
  // the rendered window is capped, and any view change restarts it.
  const [catalogShown, setCatalogShown] = useState(48);

  useEffect(() => {
    // Server-rendered data was passed in — nothing to fetch client-side.
    if (hasServerData) {
      setLoading(false);
      return;
    }
    async function fetchData() {
        try {
            setLoading(true);
            const [prodRes, catRes, revRes] = await Promise.all([
                // Fix Round 6 (video-gap #9): storefront honours the
                // admin-set manual display order (sort_order asc),
                // newest first only as the tiebreak.
                db.from('products').select('*').order('sort_order', { ascending: true }).order('created_at', { ascending: false }),
                db.from('categories').select('*').order('name', { ascending: true }),
                db.from('reviews').select('*').order('created_at', { ascending: false }).limit(6)
            ]);

            if (prodRes.error) throw prodRes.error;
            setAllProducts((prodRes.data || []).map((r: any) => ({
                ...r,
                // The raw row's `sold` is imported history from another
                // marketplace — never rendered. The legacy fallback has
                // no real sales aggregate, so the counter stays hidden.
                sold: 0,
                fulfilmentType: r.fulfilment_type ?? r.fulfilmentType ?? undefined,
            })));
            setDbCategories(catRes.data || []);
            setDbReviews((revRes.data || []).map((r: any) => ({
                buyer: r.username || "Anonymous",
                text: r.comment || "",
                date: (r.created_at || "").slice(0, 10),
                rating: typeof r.rating === "number" ? r.rating : 0,
                type: r.rating >= 4 ? "positive" : "negative",
                // WS7-1: an imported testimonial has no order on this
                // store (order_id null / Z2U-prefixed import name).
                imported: !r.order_id || String(r.username || "").startsWith("Z2U"),
            })));
        } catch (err: any) {
            console.error("Fetch Error:", err.message);
        } finally {
            setLoading(false);
        }
    }
    fetchData();
  }, []);

  const featuredItems = useMemo(() => {
    // WS7-10: the featured rail never leads with a product that cannot
    // be bought — out-of-stock items are skipped, not showcased.
    // Premium redesign (2026-12-05): this section is the home page's
    // Best Sellers grid, so it ranks by the store's REAL sold counts
    // and shows a full grid (8) instead of a 3-item rail.
    return allProducts
      .filter((p) => (p.stock ?? 0) > 0)
      .sort((a, b) => b.sold - a.sold)
      .slice(0, 8);
  }, [allProducts]);

  const trendingItems = useMemo(() => {
    return [...allProducts].reverse().slice(0, 3);
  }, [allProducts]);

  const categories = useMemo(() => {
      if (dbCategories.length > 0) return dbCategories;
      // Fallback if DB empty (optional, but requested to remove demo results)
      return [];
  }, [dbCategories]);

  // Per-category product counts for the home category tiles. Counting
  // source of truth (Fix Round 5): products carry their category as a
  // NAME string, so the real count for a category is the loaded
  // products grouped by that name — the same grouping the "Category
  // Wise Products" sections below already render from. Derived from
  // the same allProducts list the storefront displays (active,
  // unexpired listings), so a tile's count matches what opening the
  // category can actually show.
  const categoryCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of allProducts) {
      if (p.category) counts.set(p.category, (counts.get(p.category) ?? 0) + 1);
    }
    return counts;
  }, [allProducts]);
  // Problem hunt L2 (2026-12-09): the homepage reviews wall shows
  // THIS store's reviews only. Imported testimonials (carried over
  // from the owner's Z2U shop at import time) are excluded here just
  // as the stats API excludes them from the store's aggregates —
  // before this fix the wall displayed six imported reviews under a
  // "Customer Reviews" heading while /api/store/stats reported
  // total_reviews 0, two surfaces telling two different stories.
  const reviews = useMemo(() => dbReviews.filter((r: any) => !r.imported), [dbReviews]);

  // Reviews-wall aggregate (spec 4.1, Z2U pattern): the average and
  // the positive share of the reviews actually loaded — real numbers
  // from the reviews table, never a marketing figure.
  const reviewAgg = useMemo(() => {
    if (reviews.length === 0) return null;
    const avg = reviews.reduce((a: number, r: any) => a + (Number(r.rating) || 0), 0) / reviews.length;
    const positive = reviews.filter((r: any) => (Number(r.rating) || 0) >= 4).length;
    return { avg, pct: Math.round((positive / reviews.length) * 100), count: reviews.length };
  }, [reviews]);

  const products = useMemo(() => {
    let filtered = allProducts;
    
    if (searchQuery) {
        filtered = filtered.filter(p => 
            p.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
            p.category?.toLowerCase().includes(searchQuery.toLowerCase())
        );
        return filtered;
    }

    if (selectedCategory === 'All') return allProducts;
    return allProducts.filter(p => p.category === selectedCategory || selectedCategory === 'Accounts');
  }, [selectedCategory, allProducts, searchQuery]);

  // Live counts for the Delivery Type filter — computed from the
  // products in the current category view, so they always reflect real
  // stock (the old panel hard-coded 0 next to invented types).
  const deliveryCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const p of products) {
      const t = p.fulfilmentType ?? "manual";
      counts[t] = (counts[t] ?? 0) + 1;
    }
    return counts;
  }, [products]);

  // Category-view default tab (live spot-check fix, 2026-11-02): when a
  // category view opens, land on the first tab that actually has offers
  // for that category. The tabs split the category's offers into
  // non-subscription ("Available Accounts") vs subscription (the
  // Streaming category's offers, see visibleProducts) — a category
  // whose offers are ALL subscriptions must not greet the visitor with
  // the empty Accounts tab. Applied once per category entry: going
  // back to 'All' re-arms it, and a manual tab switch during the visit
  // is never overridden. When both tabs have offers — or neither does —
  // the standing default ("accounts") is kept.
  const kindDefaultAppliedFor = useRef<string | null>(null);
  useEffect(() => {
    if (selectedCategory === "All") {
      kindDefaultAppliedFor.current = null;
      return;
    }
    // Wait until the view's product list has actually loaded, and
    // never fight the search view (the category view is hidden then).
    if (searchQuery || loading) return;
    if (kindDefaultAppliedFor.current === selectedCategory) return;
    const subsCount = products.reduce(
      (n, p) => n + (p.category === "Streaming" ? 1 : 0),
      0,
    );
    setKindTab(
      products.length - subsCount === 0 && subsCount > 0
        ? "subscriptions"
        : "accounts",
    );
    kindDefaultAppliedFor.current = selectedCategory;
  }, [selectedCategory, products, loading, searchQuery]);

  // Sort + duration are per-category-view state (spec 4.2): entering a
  // different category starts from its own full, unsorted list.
  useEffect(() => {
    setDurationSel(null);
    setSortBy("featured");
  }, [selectedCategory]);

  // M9: any change to what the catalog view contains restarts the
  // rendered window at the first step.
  useEffect(() => {
    setCatalogShown(48);
  }, [selectedCategory, searchQuery, sortBy, durationSel, kindTab, nameFilter, priceMin, priceMax, deliverySel]);

  // Durations actually present in this category view (for the spec
  // 4.2 duration chips) and the view's REAL aggregate rating (for the
  // category header block) — both derived from the loaded products.
  const presentDurations = useMemo(() => {
    const set = new Set<number>();
    for (const p of products) {
      const d = durationMonths(p.title);
      if (d !== null) set.add(d);
    }
    return [...set].sort((a, b) => a - b);
  }, [products]);

  const categoryRating = useMemo(() => {
    let count = 0;
    let weighted = 0;
    for (const p of products) {
      if (p.rating && p.rating.count > 0) {
        count += p.rating.count;
        weighted += p.rating.average * p.rating.count;
      }
    }
    return count > 0 ? { count, average: weighted / count } : null;
  }, [products]);

  // The category grid after every filter is applied (F-05). Products
  // without delivery metadata count as "manual" (the schema default).
  // "Subscriptions" means the Streaming category — the store's only
  // subscription offers; "Available Accounts" is everything else.
  const visibleProducts = useMemo(() => {
    // The Shop page's full-catalog view shows EVERY product — the
    // Accounts/Subscriptions split only applies inside one category.
    let list = products.filter((p) =>
      shopAll
        ? true
        : kindTab === "subscriptions" ? p.category === "Streaming" : p.category !== "Streaming",
    );
    if (nameFilter.trim()) {
      const q = nameFilter.trim().toLowerCase();
      list = list.filter((p) => p.title.toLowerCase().includes(q));
    }
    const min = parseFloat(priceMin);
    if (!Number.isNaN(min)) list = list.filter((p) => p.price >= min);
    const max = parseFloat(priceMax);
    if (!Number.isNaN(max)) list = list.filter((p) => p.price <= max);
    if (deliverySel.length > 0) {
      list = list.filter((p) => deliverySel.includes(p.fulfilmentType ?? "manual"));
    }
    if (durationSel !== null) {
      list = list.filter((p) => durationMonths(p.title) === durationSel);
    }
    // Sort (spec 4.2) — client-side over the loaded list only; the
    // default keeps the store's own display order untouched.
    switch (sortBy) {
      case "price-asc":
        list = [...list].sort((a, b) => a.price - b.price);
        break;
      case "price-desc":
        list = [...list].sort((a, b) => b.price - a.price);
        break;
      case "sold":
        list = [...list].sort((a, b) => b.sold - a.sold);
        break;
      case "rating":
        list = [...list].sort(
          (a, b) =>
            (b.rating?.average ?? -1) - (a.rating?.average ?? -1) ||
            (b.rating?.count ?? 0) - (a.rating?.count ?? 0),
        );
        break;
      default:
        break;
    }
    return list;
  }, [products, kindTab, nameFilter, priceMin, priceMax, deliverySel, durationSel, sortBy, shopAll]);

  const filtersActive =
    nameFilter.trim() !== "" || priceMin !== "" || priceMax !== "" || deliverySel.length > 0 || durationSel !== null;

  const clearFilters = () => {
    setNameFilter("");
    setPriceMin("");
    setPriceMax("");
    setDeliverySel([]);
    setDurationSel(null);
  };

  const toggleDelivery = (id: string) =>
    setDeliverySel((prev) => (prev.includes(id) ? prev.filter((t) => t !== id) : [...prev, id]));

  // Empty-state copy (F-26) — distinguishes an empty category from
  // filters that excluded everything.
  const emptyMessage =
    products.length === 0
      ? `No offers are listed under ${catalogTitle} yet. Try another category from the storefront.`
      : filtersActive
        ? "No offers match the current filters. Clear them to see everything in this category."
        : kindTab === "subscriptions"
          ? "No subscription offers in this view — subscriptions are the Streaming category. Switch to Available Accounts, or open the Streaming category."
          : kindTab === "accounts" && products.every((p) => p.category === "Streaming")
            ? "Every offer in this category is a subscription — switch to the Subscriptions tab to see them."
            : "Nothing to show in this view right now.";

  const handleCategoryClick = (categoryName: string) => {
    setSelectedCategory(categoryName);
  };

  // Category pill row (reference design): real categories from the DB
  // with their real product counts, horizontally scrollable; the
  // active pill is the deep-green fill. Rendered above the catalog on
  // the home view and above the results in a category view, so
  // switching categories never needs the old underline tab row.
  const categoryPills = (
    <div className="flex gap-2 overflow-x-auto pb-1 -mx-1 px-1 scrollbar-hide" role="tablist" aria-label="Categories">
      {["All", ...categories.map((c: any) => c.name as string)].map((name) => {
        const active = selectedCategory === name;
        const count = name === "All" ? allProducts.length : categoryCounts.get(name) ?? 0;
        return (
          <button
            key={name}
            role="tab"
            aria-selected={active}
            onClick={() => handleCategoryClick(name)}
            className={`shrink-0 min-h-[40px] px-4 py-2 rounded-full text-[13px] font-semibold whitespace-nowrap border transition-all duration-300 active:scale-95 ${
              active
                ? "bg-gradient-to-b from-primary-500 to-primary-700 text-white border-transparent shadow-cta"
                : "bg-white text-slate-600 border-slate-200 hover:border-primary-300 hover:text-primary-700 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
            }`}
          >
            {name}
            <span className={`ml-1.5 text-[11px] font-bold ${active ? "text-white/70" : "text-slate-300"}`}>{count}</span>
          </button>
        );
      })}
    </div>
  );

  return (
    <div className="flex-1 min-w-0 flex flex-col">
      {/* Search Results (homepage sections render below in CMS order) */}
      <AnimatePresence mode="wait">
      {searchQuery ? (
          <motion.div 
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -20 }}
            className="mb-12"
          >
             {/* The query stays editable here (F-06): typing in the hero
                 box switches to this view, so the search box must live
                 here too — clearing it returns to the storefront. */}
             <div className="relative mb-8 group">
                <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-300 group-focus-within:text-primary-600 transition-colors" />
                <input
                    type="text"
                    autoFocus
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search premium accounts, categories..."
                    className="w-full bg-white border border-slate-200 rounded-2xl py-4 pl-12 pr-6 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-primary-500 focus:ring-4 focus:ring-primary-500/5 transition-all duration-300 shadow-sm"
                />
             </div>
             <div className="flex items-center justify-between mb-8 pb-4 border-b border-slate-200">
                <div className="flex items-center gap-3">
                    <h2 className="text-[20px] leading-[26px] font-bold text-ink tracking-tight">Search <span className="text-primary-600">Results</span></h2>
                </div>
                <div className="text-xs font-bold text-slate-400 uppercase tracking-widest">
                    Found{" "}<span className="text-primary-600">{products.length}</span>{" "}Matching Offers
                </div>
             </div>
             
             {products.length === 0 ? (
                <div className="bg-white rounded-[1.75rem] border border-slate-900/[0.07] p-20 text-center flex flex-col items-center shadow-card">
                    <div className="w-16 h-16 bg-primary-50 ring-1 ring-primary-100 rounded-full flex items-center justify-center text-primary-300 mb-4">
                        <AlertCircle size={32} />
                    </div>
                    <h3 className="text-lg font-bold text-slate-900 mb-2">No results found for "{searchQuery}"</h3>
                    <p className="text-slate-500 text-sm max-w-xs mx-auto">Try checking your spelling or using more general keywords to find what you're looking for.</p>
                </div>
             ) : (
                <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3 sm:gap-4 lg:gap-5">
                    {products.map((item) => (
                        <ProductCard key={item.id} item={item} />
                    ))}
                </div>
             )}
          </motion.div>
      ) : null}
      </AnimatePresence>

      {/* Category pills — home view navigation (real categories). */}
      {!searchQuery && !inCatalog && (
        <div className="mb-8" style={{ order: 0 }}>{categoryPills}</div>
      )}

      {/* Featured List — homepage section (CMS: visibility, title, order) */}
      {!searchQuery && !inCatalog && sections.featured.enabled && (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5 }}
            style={{ order: orderOf("featured") }}
          >
            <div className="mb-12">
                {/* Section header per spec 4.0: H2 20/26 700 in ink,
                    no icon furniture competing with the products. */}
                <div className="flex items-end justify-between gap-3 mb-5">
                    <h2 className="text-[20px] leading-[26px] font-bold text-ink tracking-tight"><SplitTitle title={sections.featured.title} accentClassName="text-primary-600" /></h2>
                </div>
                <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3 sm:gap-4 lg:gap-5">
                {featuredItems.map((item) => (
                    <ProductCard key={item.id} item={item} />
                ))}
                </div>
            </div>
          </motion.div>
      )}

      {/* Trending Products — homepage section (CMS: visibility, title, order) */}
      {!searchQuery && !inCatalog && sections.trending.enabled && (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5 }}
            style={{ order: orderOf("trending") }}
          >
            <div className="mb-12">
                <div className="flex items-end justify-between gap-3 mb-5">
                    <h2 className="text-[20px] leading-[26px] font-bold text-ink tracking-tight"><SplitTitle title={sections.trending.title} accentClassName="text-teal-600" /></h2>
                </div>
                <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3 sm:gap-4 lg:gap-5">
                {trendingItems.map((item) => (
                    <ProductCard key={item.id} item={item} />
                ))}
                </div>
            </div>
          </motion.div>
      )}

      {/* All Categories / Products List - Hide when searching. In the
          'All' view this card is the CMS "categories" homepage section
          (toggleable + orderable); in a category view it is the product
          listing itself and always renders. */}
      {!searchQuery && (inCatalog || sections.categories.enabled) && (
        <div className="bg-white rounded-[1.75rem] border border-slate-900/[0.07] p-4 sm:p-6 lg:p-8 mb-12 relative shadow-panel" style={{ order: orderOf("categories") }}>
          {/* (The decorative blur blob that used to sit here is gone:
              the panel no longer clips overflow, which the category
              view's sticky toolbar requires to stick.) */}

          {!inCatalog ? (
            <>
                <div className="flex items-end justify-between gap-3 mb-6">
                    <h2 className="text-[20px] leading-[26px] font-bold text-ink tracking-tight"><SplitTitle title={sections.categories.title} accentClassName="text-primary-600" /></h2>
                </div>

                {/* The old underline tab row ('Accounts / Items / Money /
                    Boosting / …') named categories that mostly do not
                    exist in the catalog — category navigation is the
                    real pill row above the catalog now. */}

                {/* Premium redesign (2026-12-05, Adopt #3): ONE search
                    field per screen — the hero field on home, the header
                    elsewhere. The duplicate in-panel search box that
                    used to live here is gone; the Search Results view
                    keeps its own editable box (F-06 behaviour there is
                    unchanged). */}

                {/* Category tiles (spec 4.1): visual tiles, top 8 on the
                    home with a "View all" tile — the full set is one tap
                    away, never a 29-item dump pushing products down. */}
                <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4 mb-12">
                    {(showAllCats ? categories : categories.slice(0, 8)).map((cat, idx) => {
                        const count = categoryCounts.get(cat.name) ?? 0;
                        return (
                        <div
                            key={cat.id || idx}
                            onClick={() => handleCategoryClick(cat.name)}
                            className="bg-white border border-slate-900/[0.06] rounded-card overflow-hidden hover:-translate-y-0.5 hover:border-primary-500/40 hover:shadow-card-hover transition-all duration-300 cursor-pointer group shadow-card text-left"
                        >
                            {/* Art band: the category's initials on the
                                brand gradient — one consistent art style
                                for every tile (spec 4.0 imagery rule). */}
                            <span className="h-16 sm:h-20 bg-gradient-to-br from-primary-500 via-emerald-500 to-teal-500 flex items-center justify-center font-display font-extrabold text-white text-xl tracking-wide group-hover:scale-[1.03] transition-transform" aria-hidden>
                                {cat.name.split(/\s+/).filter(Boolean).slice(0, 2).map((w: string) => w.charAt(0)).join("").toUpperCase()}
                            </span>
                            <span className="block p-3">
                                <span className="block text-[13px] font-bold text-ink group-hover:text-primary-700 transition-colors truncate">{cat.name}</span>
                                <span className="block mt-0.5 text-[11px] font-semibold text-mist tabular-nums">{count} {count === 1 ? "product" : "products"}</span>
                            </span>
                        </div>
                        );
                    })}
                    {categories.length > 8 && (
                        <button
                            type="button"
                            onClick={() => setShowAllCats((v) => !v)}
                            aria-expanded={showAllCats}
                            className="rounded-card border border-dashed border-primary-300 bg-primary-50/60 min-h-[7.5rem] flex flex-col items-center justify-center gap-1.5 text-primary-700 hover:bg-primary-50 hover:border-primary-400 transition-all duration-300 active:scale-[0.99]"
                        >
                            <span className="text-[13px] font-bold">{showAllCats ? "Show less" : `View all ${categories.length} categories`}</span>
                            <span className="text-[11px] font-semibold text-primary-500">{showAllCats ? "Back to the top categories" : "Every category in the store"}</span>
                        </button>
                    )}
                </div>

                {/* Category Wise Products */}
                {categories.slice(0, 3).map((cat) => {
                    const catProducts = allProducts.filter(p => p.category === cat.name);
                    if (catProducts.length === 0) return null;
                    return (
                        <div key={cat.name} className="mb-12 last:mb-0">
                            <div className="flex justify-between items-end mb-6">
                                <div>
                                    <h3 className="text-[17px] font-bold text-ink mb-1">{cat.name}</h3>
                                    <div className="h-1 w-12 bg-gradient-to-r from-primary-500 to-teal-400 rounded-full"></div>
                                </div>
                                <button 
                                    onClick={() => handleCategoryClick(cat.name)} 
                                    className="text-xs font-bold text-primary-600 hover:text-primary-500 uppercase tracking-widest flex items-center gap-2 group py-2.5 px-1 -mr-1 min-h-[44px]"
                                >
                                    Explore All
                                    <TrendingUp className="w-3.5 h-3.5 group-hover:translate-x-1 transition-transform" />
                                </button>
                            </div>
                            <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3 sm:gap-4 lg:gap-5">
                                {catProducts.slice(0, 4).map((item) => (
                                    <ProductCard key={item.id} item={item} />
                                ))}
                            </div>
                        </div>
                    );
                })}
            </>
        ) : (
            <div className="flex flex-col gap-6">
                {/* Category pills — switch categories without going back. */}
                {categoryPills}
                {/* Category header block (spec 4.2, G2G pattern): the
                    category name as the page H1, its product count, the
                    category's REAL aggregate rating, and the one-line
                    escrow note — trust stated where the buying starts. */}
                <div>
                    {shopAll ? (
                        <Link
                            href="/"
                            className="min-h-[44px] -mt-2 text-xs font-bold text-slate-400 hover:text-primary-600 flex items-center gap-2 uppercase tracking-widest transition-colors group"
                        >
                            <div className="p-1.5 bg-slate-100 rounded-lg group-hover:bg-primary-50 transition-colors">
                                <TrendingUp className="w-3.5 h-3.5 rotate-[-90deg]" />
                            </div>
                            Back to Home
                        </Link>
                    ) : (
                        <button
                            onClick={() => handleCategoryClick('All')}
                            className="min-h-[44px] -mt-2 text-xs font-bold text-slate-400 hover:text-primary-600 flex items-center gap-2 uppercase tracking-widest transition-colors group"
                        >
                            <div className="p-1.5 bg-slate-100 rounded-lg group-hover:bg-primary-50 transition-colors">
                                <TrendingUp className="w-3.5 h-3.5 rotate-[-90deg]" />
                            </div>
                            Back to Store
                        </button>
                    )}
                    <h1 className="text-2xl sm:text-[1.7rem] font-display font-extrabold text-ink tracking-tight leading-tight">{catalogTitle}</h1>
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[12px] font-semibold text-mist">
                        <span className="tabular-nums">{products.length} {products.length === 1 ? "product" : "products"}</span>
                        {categoryRating && (
                            <span className="flex items-center gap-1.5" aria-label={`Rated ${categoryRating.average.toFixed(1)} out of 5 from ${categoryRating.count} reviews`}>
                                <span className="flex gap-0.5">
                                    {[1, 2, 3, 4, 5].map((i) => (
                                        <Star key={i} className={`w-3.5 h-3.5 ${i <= Math.round(categoryRating.average) ? "text-amber-400 fill-current" : "text-slate-200 fill-current"}`} />
                                    ))}
                                </span>
                                <span className="text-slate-700 font-bold tabular-nums">{categoryRating.average.toFixed(1)}</span>
                                <span className="tabular-nums">({categoryRating.count} {categoryRating.count === 1 ? "review" : "reviews"})</span>
                            </span>
                        )}
                    </div>
                    <p className="mt-2.5 flex items-center gap-1.5 text-[12px] font-semibold text-primary-700">
                        <ShieldCheck className="w-4 h-4 text-primary-600 shrink-0" />
                        Payments are held in escrow until you confirm delivery.
                    </p>
                </div>
                {/* Sticky toolbar (spec 4.2): result count, Sort and
                    Filter stay pinned under the site header while the
                    grid scrolls; the duration chips ride in a second
                    row. Negative margins stretch it across the panel's
                    padding so it reads as one bar. */}
                <div className="sticky top-[124px] lg:top-16 z-20 -mx-4 sm:-mx-6 lg:-mx-8 px-4 sm:px-6 lg:px-8 py-3 bg-white/95 backdrop-blur border-y border-slate-100">
                    <div className="flex items-center justify-between gap-3">
                        <div className="text-xs font-bold text-slate-400 uppercase tracking-widest whitespace-nowrap">
                            Showing{" "}<span className="text-slate-900 tabular-nums">{visibleProducts.length}</span>{" "}Results
                        </div>
                        <div className="flex items-center gap-2">
                            <label className="sr-only" htmlFor="aso-sort">Sort products</label>
                            <select
                                id="aso-sort"
                                value={sortBy}
                                onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
                                className="field rounded-xl pl-3 pr-2 py-2.5 min-h-[44px] text-xs font-bold text-slate-700 max-w-[10.5rem]"
                            >
                                <option value="featured">Sort: Featured</option>
                                <option value="price-asc">Price: Low to High</option>
                                <option value="price-desc">Price: High to Low</option>
                                <option value="sold">Best Selling</option>
                                <option value="rating">Top Rated</option>
                            </select>
                            <button
                                type="button"
                                onClick={() => setFiltersOpen((v) => !v)}
                                aria-expanded={filtersOpen}
                                className="md:hidden min-h-[44px] px-4 inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white text-xs font-bold uppercase tracking-widest text-slate-600 shadow-sm shrink-0"
                            >
                                <SlidersHorizontal className="w-4 h-4 text-primary-600" />
                                Filters{filtersActive ? ` (${(nameFilter.trim() ? 1 : 0) + (priceMin || priceMax ? 1 : 0) + deliverySel.length + (durationSel !== null ? 1 : 0)})` : ""}
                            </button>
                        </div>
                    </div>
                    {presentDurations.length > 1 && (
                        <div className="flex gap-2 overflow-x-auto scrollbar-hide mt-3 pb-0.5 -mx-1 px-1" role="group" aria-label="Filter by duration">
                            {[{ d: null as number | null, label: "All durations" }, ...presentDurations.map((d) => ({ d: d as number | null, label: d === 12 ? "12 months" : `${d} ${d === 1 ? "month" : "months"}` }))].map(({ d, label }) => {
                                const active = durationSel === d;
                                return (
                                    <button
                                        key={label}
                                        type="button"
                                        onClick={() => setDurationSel(d)}
                                        aria-pressed={active}
                                        className={`shrink-0 min-h-[36px] px-3.5 rounded-full text-[12px] font-bold whitespace-nowrap border transition-all active:scale-95 ${
                                            active
                                                ? "bg-gradient-to-b from-primary-500 to-primary-700 text-white border-transparent shadow-cta"
                                                : "bg-white text-slate-600 border-slate-200 hover:border-primary-300 hover:text-primary-700"
                                        }`}
                                    >
                                        {label}
                                    </button>
                                );
                            })}
                        </div>
                    )}
                </div>
                <div className="flex flex-col md:flex-row gap-8">
                {/* Mobile filter backdrop (bottom-sheet pattern, spec 4.2) */}
                {filtersOpen && (
                    <div className="fixed inset-0 bg-slate-900/40 z-[110] md:hidden" onClick={() => setFiltersOpen(false)} aria-hidden />
                )}
                {/* Filters — every control is live (F-05). On mobile this
                    is a bottom sheet over the backdrop above; on md+ it
                    is the standing left rail, exactly as before. */}
                <div className={`${
                    filtersOpen
                        ? "fixed inset-x-0 bottom-0 z-[120] max-h-[85vh] overflow-y-auto rounded-t-[1.5rem] bg-white p-5 pb-8 shadow-popover md:static md:z-auto md:max-h-none md:overflow-visible md:rounded-none md:bg-transparent md:p-0 md:shadow-none"
                        : "hidden"
                } md:block w-full md:w-72 shrink-0`}>
                  <div className="flex items-center justify-between mb-5 md:hidden">
                    <span className="text-sm font-bold text-ink">Filters</span>
                    <button
                        type="button"
                        onClick={() => setFiltersOpen(false)}
                        aria-label="Close filters"
                        className="min-w-[44px] min-h-[44px] -mr-2 flex items-center justify-center rounded-full text-slate-500 hover:bg-slate-50"
                    >
                        <X className="w-5 h-5" />
                    </button>
                  </div>
                  <div className="space-y-8">
                    <div>
                        <h3 className="text-sm font-bold text-slate-900 mb-4 uppercase tracking-widest text-primary-600">Search Offers</h3>
                        <div className="relative">
                            <input
                                type="text"
                                value={nameFilter}
                                onChange={(e) => setNameFilter(e.target.value)}
                                placeholder="Filter by name..."
                                className="w-full field rounded-xl px-4 py-3 text-sm text-slate-900"
                            />
                            <Search className="absolute right-4 top-3.5 w-4 h-4 text-slate-300" />
                        </div>
                    </div>

                    <div>
                        <h3 className="text-sm font-bold text-slate-900 mb-4 uppercase tracking-widest text-primary-600">Price Range</h3>
                        <div className="flex gap-3 items-center">
                            <input
                                type="text"
                                inputMode="decimal"
                                value={priceMin}
                                onChange={(e) => setPriceMin(e.target.value)}
                                placeholder="Min"
                                className="w-full field rounded-xl px-4 py-3 text-sm text-slate-900"
                            />
                            <span className="text-slate-300">—</span>
                            <input
                                type="text"
                                inputMode="decimal"
                                value={priceMax}
                                onChange={(e) => setPriceMax(e.target.value)}
                                placeholder="Max"
                                className="w-full field rounded-xl px-4 py-3 text-sm text-slate-900"
                            />
                        </div>
                    </div>

                    <div className="space-y-6">
                        <div className="pt-4 border-t border-slate-100">
                            <div className="flex items-center justify-between mb-4">
                                <h3 className="text-sm font-bold text-slate-900 uppercase tracking-widest">Delivery Type</h3>
                                <MinusCircle className="w-4 h-4 text-slate-300" />
                            </div>
                            <div className="space-y-3">
                                {DELIVERY_TYPES.map((t) => {
                                    const checked = deliverySel.includes(t.id);
                                    return (
                                        <label key={t.id} className="flex items-center justify-between group cursor-pointer py-2">
                                            <div className="flex items-center gap-3">
                                                <input
                                                    type="checkbox"
                                                    className="hidden"
                                                    checked={checked}
                                                    onChange={() => toggleDelivery(t.id)}
                                                />
                                                <div className={`w-5 h-5 rounded border flex items-center justify-center transition-colors shadow-inner ${checked ? "border-primary-500 bg-primary-500" : "border-slate-200 bg-slate-50 group-hover:border-primary-500"}`}>
                                                    {checked && <Check className="w-3.5 h-3.5 text-white" />}
                                                </div>
                                                <span className={`text-sm transition-colors ${checked ? "text-slate-900 font-medium" : "text-slate-500 group-hover:text-slate-900"}`}>{t.label}</span>
                                            </div>
                                            <span className="text-[10px] font-bold text-slate-300">{deliveryCounts[t.id] ?? 0}</span>
                                        </label>
                                    );
                                })}
                            </div>
                            <p className="text-[11px] text-slate-400 leading-relaxed mt-4">
                                Filter by how an offer is delivered. Counts reflect the offers in this category.
                            </p>
                        </div>
                    </div>
                  </div>
                  {/* Bottom-sheet apply row (mobile only): the filters
                      apply live, this just closes the sheet onto the
                      results with their live count. */}
                  <button
                      type="button"
                      onClick={() => setFiltersOpen(false)}
                      className="btn-primary md:hidden w-full mt-6 py-3.5 min-h-[48px] rounded-xl text-[11px] font-bold uppercase tracking-widest"
                  >
                      Show {visibleProducts.length} {visibleProducts.length === 1 ? "Result" : "Results"}
                  </button>
                </div>

                {/* Right Product Grid */}
                <div className="flex-1 min-w-0">
                    {/* Segmented pill control (was an underline tab row
                        whose second tab clipped off the phone screen —
                        "SUBS…" — and read as broken). Both options now
                        fit side by side at 360px; the active pill is a
                        raised white thumb on a slate track. Hidden in
                        the Shop page's full-catalog view, which lists
                        every product without the split. */}
                    {!shopAll && (
                    <div className="flex p-1 gap-1 mb-8 bg-primary-50/80 shadow-[inset_0_1px_3px_rgba(13,34,24,0.06)] border border-primary-100 rounded-2xl overflow-x-auto scrollbar-hide">
                         <button
                            type="button"
                            onClick={() => setKindTab("accounts")}
                            aria-pressed={kindTab === "accounts"}
                            className={`flex-1 min-h-[44px] px-3 sm:px-6 rounded-xl text-[11px] sm:text-xs font-bold uppercase tracking-widest whitespace-nowrap transition-all duration-300 ${
                                kindTab === "accounts"
                                    ? "bg-white text-primary-700 shadow-card ring-1 ring-primary-100"
                                    : "text-slate-500 hover:text-slate-900"
                            }`}
                         >
                            Available Accounts
                         </button>
                         <button
                            type="button"
                            onClick={() => setKindTab("subscriptions")}
                            aria-pressed={kindTab === "subscriptions"}
                            className={`flex-1 min-h-[44px] px-3 sm:px-6 rounded-xl text-[11px] sm:text-xs font-bold uppercase tracking-widest whitespace-nowrap transition-all duration-300 ${
                                kindTab === "subscriptions"
                                    ? "bg-white text-primary-700 shadow-card ring-1 ring-primary-100"
                                    : "text-slate-500 hover:text-slate-900"
                            }`}
                         >
                            Subscriptions
                         </button>
                    </div>
                    )}

                    {visibleProducts.length === 0 ? (
                        <div className="bg-white rounded-[1.75rem] border border-slate-900/[0.07] shadow-card p-16 text-center flex flex-col items-center">
                            <div className="w-16 h-16 bg-primary-50 rounded-full flex items-center justify-center text-primary-300 mb-4 ring-1 ring-primary-100">
                                <AlertCircle size={32} />
                            </div>
                            <h3 className="text-lg font-bold text-slate-900 mb-2">No offers found</h3>
                            <p className="text-slate-500 text-sm max-w-sm mx-auto">{emptyMessage}</p>
                            {filtersActive && (
                                <button
                                    type="button"
                                    onClick={clearFilters}
                                    className="btn-primary mt-6 px-6 py-3 rounded-xl text-[11px] font-bold uppercase tracking-widest"
                                >
                                    Clear Filters
                                </button>
                            )}
                        </div>
                    ) : (
                        <>
                        <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4 lg:gap-5">
                            {visibleProducts.slice(0, catalogShown).map((item) => (
                                <ProductCard key={item.id} item={item} />
                            ))}
                        </div>
                        {catalogShown < visibleProducts.length && (
                            <div className="mt-10 flex justify-center">
                                <button
                                    type="button"
                                    onClick={() => setCatalogShown((s) => s + 48)}
                                    className="px-10 py-4 rounded-xl border border-primary-200 text-primary-600 text-xs font-bold uppercase tracking-widest hover:bg-primary-50 hover:border-primary-500 transition-all duration-300 shadow-sm"
                                >
                                    Show More Products ({visibleProducts.length - catalogShown} remaining)
                                </button>
                            </div>
                        )}
                        </>
                    )}
                </div>
                </div>
            </div>
        )}
      </div>
      )}

      {/* Customer Reviews — homepage section (CMS: visibility, title, order) */}
      {sections.reviews.enabled && (
      <div className="bg-white rounded-[1.75rem] border border-slate-900/[0.07] p-4 sm:p-6 lg:p-8 mb-12 shadow-panel" style={{ order: orderOf("reviews") }}>
        <div className="flex flex-wrap justify-between items-end gap-4 mb-8">
            <h2 className="text-[20px] leading-[26px] font-bold text-ink tracking-tight"><SplitTitle title={sections.reviews.title} accentClassName="text-primary-600" /></h2>
            {reviewAgg && (
                <div className="flex items-center gap-3" aria-label={`Average rating ${reviewAgg.avg.toFixed(1)} out of 5, ${reviewAgg.pct}% positive, from ${reviewAgg.count} reviews`}>
                    <span className="font-display text-3xl font-extrabold text-ink leading-none tabular-nums">{reviewAgg.avg.toFixed(1)}</span>
                    <span>
                        <span className="flex gap-0.5">
                            {[1, 2, 3, 4, 5].map((i) => (
                                <Star key={i} className={`w-3.5 h-3.5 ${i <= Math.round(reviewAgg.avg) ? "text-amber-400 fill-current" : "text-slate-200 fill-current"}`} />
                            ))}
                        </span>
                        <span className="block mt-1 text-[11px] font-bold text-mist uppercase tracking-wider tabular-nums">{reviewAgg.pct}% positive · {reviewAgg.count} reviews</span>
                    </span>
                </div>
            )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-px bg-slate-100 rounded-2xl overflow-hidden border border-slate-100 shadow-sm">
            {reviews.slice(0, reviewsShown).map((review, idx) => (
                <div key={idx} className="bg-white p-6 hover:bg-slate-50 transition-all duration-300 flex flex-col justify-between group">
                    <div className="flex items-start justify-between mb-4">
                        <div className="flex items-center gap-2">
                            {review.type === 'positive' ? (
                                <div className="flex items-center gap-1.5 text-primary-600 bg-primary-50 px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider border border-primary-100">
                                    <ThumbsUp className="w-3 h-3 fill-current" />
                                    <span>Recommended</span>
                                </div>
                            ) : (
                                <div className="flex items-center gap-1.5 text-red-600 bg-red-50 px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider border border-red-100">
                                    <MinusCircle className="w-3 h-3" />
                                    <span>Issues</span>
                                </div>
                            )}
                        </div>
                        <div className="text-[10px] text-slate-400 font-bold uppercase tracking-widest">{review.date}</div>
                    </div>
                    
                    <p className="text-sm text-slate-600 leading-relaxed mb-6 group-hover:text-slate-900 transition-colors line-clamp-3 italic">
                        "{review.text}"
                    </p>

                    <div className="flex items-center justify-between pt-4 border-t border-slate-50">
                        <div className="flex items-center gap-3">
                            <div className="w-8 h-8 rounded-lg bg-slate-100 flex items-center justify-center text-[10px] font-bold text-primary-600 border border-slate-200">
                                {review.buyer.substring(0, 2).toUpperCase()}
                            </div>
                            <div className="flex flex-col">
                                <span className="text-xs font-bold text-slate-900 tracking-tight">{review.buyer}</span>
                                {review.imported ? (
                                    <span className="text-[9px] text-slate-400 uppercase tracking-widest font-bold">Review from our Z2U shop</span>
                                ) : (
                                    <span className="text-[9px] text-slate-400 uppercase tracking-widest font-bold">Verified Buyer</span>
                                )}
                            </div>
                        </div>
                        {/* The review's OWN rating from the reviews
                            table (this row used to paint five stars on
                            every review regardless of its score). */}
                        <div className="flex gap-0.5">
                            {[1,2,3,4,5].map(i => (
                                <Star key={i} className={`w-3 h-3 ${i <= (review.rating ?? 0) ? "text-amber-400 fill-current" : "text-slate-200 fill-current"}`} />
                            ))}
                        </div>
                    </div>
                </div>
            ))}
        </div>

        {/* F-23: the button pages in more of the loaded reviews and is
            hidden once everything is shown; with no reviews at all, an
            honest empty state replaces it. */}
        {reviews.length === 0 ? (
            <p className="mt-10 text-center text-sm text-slate-400 font-medium">
                No reviews yet — reviews appear here once buyers rate completed orders.
            </p>
        ) : reviewsShown < reviews.length ? (
            <div className="mt-10 flex justify-center">
                <button
                    type="button"
                    onClick={() => setReviewsShown((s) => s + 4)}
                    className="px-10 py-4 rounded-xl border border-primary-200 text-primary-600 text-xs font-bold uppercase tracking-widest hover:bg-primary-50 hover:border-primary-500 transition-all duration-300 shadow-sm"
                >
                    Load More Testimonials
                </button>
            </div>
        ) : null}
      </div>
      )}
    </div>
  );
}
