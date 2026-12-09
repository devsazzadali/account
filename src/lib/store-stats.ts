// AccountStoreOne — the public store-stats block, computed server-side.
//
// Problem hunt M10 (2026-12-09): the SellerTrustCard on product pages
// fetched /api/store/stats only in the browser, so the server-rendered
// HTML (what crawlers, link previews and first paint see) showed "—"
// for every figure even though the API returns real aggregates. This
// helper computes the SAME public `stats` block the API serves — same
// queries, same definitions (this store's own reviews only; the
// 90-day completion/dispute windows) — so a server component can hand
// the card real numbers for its first render. The card still refreshes
// from the API in the browser afterwards.
//
// Definitions mirror src/app/api/store/stats/route.ts exactly; the QA
// loop compares this helper's output against the live API payload.

import { prisma } from "@/src/lib/db";
import { getAllSettings, SETTING_KEYS } from "@/src/lib/settings-store";
import { summarizeOrders } from "@/src/lib/order-summary";

const DAY = 24 * 60 * 60 * 1000;

function pct(num: number, den: number): number | null {
  if (den <= 0) return null;
  return Number(((num / den) * 100).toFixed(2));
}

export interface PublicStoreStats {
  store_name: string | undefined;
  description: string | undefined;
  store_logo_url: string | null;
  total_reviews: number;
  average_rating: number | null;
  positive_pct: number | null;
  completed_orders: number;
  completion_rate_90d: number | null;
  dispute_rate_90d: number | null;
  store_open: boolean;
}

export async function computePublicStoreStats(): Promise<PublicStoreStats> {
  const s = await getAllSettings();
  const now = Date.now();
  const since90 = new Date(now - 90 * DAY);

  const [reviewAgg, reviewPositive, reviewCount, orderRows, orders90, disputes90] =
    await Promise.all([
      prisma.review.aggregate({
        _sum: { rating: true },
        where: { isHidden: false, orderId: { not: null } },
      }),
      prisma.review.count({
        where: { rating: { gte: 4 }, isHidden: false, orderId: { not: null } },
      }),
      prisma.review.count({ where: { isHidden: false, orderId: { not: null } } }),
      prisma.order.findMany({
        select: { status: true, paymentStatus: true, totalPrice: true, createdAt: true, paidAt: true },
      }),
      prisma.order.count({ where: { createdAt: { gte: since90 } } }),
      prisma.dispute.count({ where: { createdAt: { gte: since90 } } }),
    ]);

  const summary = summarizeOrders(
    orderRows.map((o) => ({
      status: o.status,
      paymentStatus: o.paymentStatus,
      totalPrice: Number(o.totalPrice) || 0,
    })),
  );

  // completion_rate_90d — same window/definition as the stats route:
  // completed ÷ (completed + refunded + cancelled-after-payment) over
  // orders created in the last 90 days; null when nothing in the
  // window reached a paid outcome.
  const completionRate90d = ((): number | null => {
    const since = now - 90 * DAY;
    let completed = 0;
    let refunded = 0;
    let cancelledAfterPayment = 0;
    for (const o of orderRows) {
      if (o.createdAt.getTime() < since) continue;
      const st = (o.status || "").toLowerCase();
      if (st === "completed") completed += 1;
      else if (o.paymentStatus === "refunded" || st === "refunded") refunded += 1;
      else if ((st === "canceled" || st === "cancelled") && o.paidAt) cancelledAfterPayment += 1;
    }
    return pct(completed, completed + refunded + cancelledAfterPayment);
  })();

  const disputeRate90d = pct(disputes90, orders90) ?? 0;
  const averageRating =
    reviewCount > 0 ? Number(((reviewAgg._sum.rating ?? 0) / reviewCount).toFixed(1)) : null;
  const positivePct = reviewCount > 0 ? pct(reviewPositive, reviewCount) : null;

  return {
    store_name: s[SETTING_KEYS.storeName],
    description: s[SETTING_KEYS.storeDescription],
    store_logo_url: s[SETTING_KEYS.storeLogoUrl] || null,
    total_reviews: reviewCount,
    average_rating: averageRating,
    positive_pct: positivePct,
    completed_orders: summary.completed,
    completion_rate_90d: completionRate90d,
    dispute_rate_90d: disputeRate90d,
    store_open: s[SETTING_KEYS.storeOpen] !== "false",
  };
}
