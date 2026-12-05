// AccountStoreOne — REAL store statistics.
//
// Every number is computed from live tables — this endpoint exists
// specifically to replace the old hardcoded "45,290 reviews" fiction,
// and (FIX-5, 2026-12-05) the imported review baseline fiction too:
// review figures are the rows in the reviews table, nothing added.
//
// Two shapes (WS10): anonymous / buyer callers get ONLY what the
// storefront displays (name, description, review aggregates, completed
// orders, 90-day dispute rate, open state). Revenue, per-window dispute
// rates, the full order summary and sales-by-day are store internals
// and are served only to a staff session (admin / moderator — the
// admin console and Sold Orders counts consume them).
//
// ONE success rate (WS11-F5): `successRate` from summarizeOrders —
// completed ÷ non-canceled orders — is the only completion figure in
// the payload; every alias carries that same value. The dispute rate
// and the disputed count come from the same source (the disputes
// table), so they can never contradict each other.

import { prisma } from "@/src/lib/db";
import { getAllSettings, SETTING_KEYS } from "@/src/lib/settings-store";
import { summarizeOrders } from "@/src/lib/order-summary";
import { getSessionContext } from "@/src/lib/auth-server";

const DAY = 24 * 60 * 60 * 1000;

function pct(num: number, den: number): number | null {
  if (den <= 0) return null;
  return Number(((num / den) * 100).toFixed(2));
}

async function disputeRate(since: Date | null): Promise<number | null> {
  const where = since ? { createdAt: { gte: since } } : {};
  const [orders, disputes] = await Promise.all([
    prisma.order.count({ where }),
    prisma.dispute.count({ where }),
  ]);
  return pct(disputes, orders) ?? 0;
}

/** A configured support address is public only when it is a real,
 *  deliverable address — a placeholder ending in `.example` is never
 *  broadcast (WS6-F9 / WS10). */
function publicSupportEmail(raw: string | undefined): string | null {
  const v = (raw ?? "").trim();
  if (!v || v.toLowerCase().endsWith(".example")) return null;
  return v;
}

export async function GET(req: Request) {
  try {
    const s = await getAllSettings();
    const ctx = await getSessionContext(req).catch(() => null);
    // Reviewer A S2-3: a deactivated manager is not staff here either —
    // every other staff surface drops them via the risk-profile check.
    const isStaff =
      ctx?.profile.role === "admin" ||
      (ctx?.profile.role === "moderator" && ctx?.user?.id
        ? !((await prisma.userRiskProfile
            .findUnique({ where: { userId: ctx.user.id }, select: { isBlocked: true } })
            .catch(() => null))?.isBlocked ?? false)
        : false);
    const now = Date.now();
    const [
      reviewAgg,
      reviewPositive,
      reviewCount,
      orderRows,
      disputesTotal,
      disputeRate7d,
      disputeRate30d,
      disputeRateAll,
      disputeRate90d,
    ] = await Promise.all([
      // Review aggregates = this store's OWN reviews only (WS7-1,
      // 2026-12-05): rows imported from the seller's Z2U shop carry no
      // order (orderId is null) — they are testimonials from another
      // storefront, displayed labelled as such, and never counted in
      // this store's rating, totals or positive percentage.
      prisma.review.aggregate({
        _sum: { rating: true },
        where: { isHidden: false, orderId: { not: null } },
      }),
      prisma.review.count({
        where: { rating: { gte: 4 }, isHidden: false, orderId: { not: null } },
      }),
      prisma.review.count({ where: { isHidden: false, orderId: { not: null } } }),
      // ONE canonical order summary for every consumer (Seller
      // Information, storefront, admin Home, Sold Orders counts),
      // computed by summarizeOrders with case-insensitive
      // terminal-state matching; its buckets sum to the total.
      prisma.order.findMany({ select: { status: true, paymentStatus: true, totalPrice: true, createdAt: true, paidAt: true } }),
      prisma.dispute.count(),
      disputeRate(new Date(now - 7 * DAY)),
      disputeRate(new Date(now - 30 * DAY)),
      disputeRate(null),
      disputeRate(new Date(now - 90 * DAY)),
    ]);

    const summary = summarizeOrders(
      orderRows.map((o) => ({ status: o.status, paymentStatus: o.paymentStatus, totalPrice: Number(o.totalPrice) || 0 })),
    );

    // Z2U-parity trust figure (2026-12-05): the shop header on Z2U
    // leads with an order-completion % next to the dispute rate, both
    // over the last 3 months. ASO mirrors that window and definition:
    //   completion_rate_90d = completed ÷ (completed + refunded +
    //   cancelled-after-payment), over orders CREATED in the last 90
    //   days. "Refunded" = a paid order that ended in a wallet refund
    //   (payment_status refunded, incl. auto-cancels); "cancelled
    //   after payment" = status Canceled with a paid_at stamp that
    //   did not land in the refunded bucket. Unpaid cancels and
    //   still-open orders never enter the denominator — the rate
    //   judges only orders that reached a paid outcome. Null when no
    //   order in the window reached one (consumers render "—").
    const completionRate90d = ((): number | null => {
      const since = now - 90 * DAY;
      let completed = 0;
      let refunded = 0;
      let cancelledAfterPayment = 0;
      for (const o of orderRows) {
        if (o.createdAt.getTime() < since) continue;
        const s = (o.status || "").toLowerCase();
        if (s === "completed") completed += 1;
        else if (o.paymentStatus === "refunded" || s === "refunded") refunded += 1;
        else if ((s === "canceled" || s === "cancelled") && o.paidAt) cancelledAfterPayment += 1;
      }
      return pct(completed, completed + refunded + cancelledAfterPayment);
    })();
    const completedCount = summary.completed;
    const canceledCount = summary.canceled;
    const totalOrders = summary.total;
    const processingCount = summary.waiting;
    const paidRevenue = summary.paidRevenue;

    // Sales by day — PAID orders bucketed by order date (UTC), last 14
    // days including today, zero-filled. Staff-only (see header).
    const salesByDay: { date: string; orders: number; revenue: number }[] = [];
    {
      const byDay = new Map<string, { orders: number; revenue: number }>();
      for (const o of orderRows) {
        if (o.paymentStatus !== "paid") continue;
        const key = o.createdAt.toISOString().slice(0, 10);
        const cell = byDay.get(key) || { orders: 0, revenue: 0 };
        cell.orders += 1;
        cell.revenue += Number(o.totalPrice) || 0;
        byDay.set(key, cell);
      }
      for (let i = 13; i >= 0; i--) {
        const d = new Date(now - i * DAY);
        const key = d.toISOString().slice(0, 10);
        const cell = byDay.get(key) || { orders: 0, revenue: 0 };
        salesByDay.push({ date: key, orders: cell.orders, revenue: Math.round(cell.revenue * 100) / 100 });
      }
    }

    const averageRating =
      reviewCount > 0
        ? Number(((reviewAgg._sum.rating ?? 0) / reviewCount).toFixed(1))
        : null;
    const positivePct = reviewCount > 0 ? pct(reviewPositive, reviewCount) : null;
    // THE success rate — one definition, one value, everywhere.
    const successRate = summary.successRate;
    const storeOpen = s[SETTING_KEYS.storeOpen] !== "false";
    const supportEmail = publicSupportEmail(s[SETTING_KEYS.supportEmail]);

    const statsBlock = {
      store_name: s[SETTING_KEYS.storeName],
      description: s[SETTING_KEYS.storeDescription],
      store_logo_url: s[SETTING_KEYS.storeLogoUrl] || null,
      total_reviews: reviewCount,
      average_rating: averageRating,
      positive_pct: positivePct,
      completed_orders: completedCount,
      completion_rate_90d: completionRate90d,
      dispute_rate_90d: disputeRate90d,
      store_open: storeOpen,
    };

    const pub = {
      store_name: s[SETTING_KEYS.storeName],
      store_description: s[SETTING_KEYS.storeDescription],
      support_email: supportEmail,
      store_logo_url: s[SETTING_KEYS.storeLogoUrl] || null,
      store_banner_url: s[SETTING_KEYS.storeBannerUrl] || null,
      store_open: storeOpen,
      support_hours: s[SETTING_KEYS.supportHours] || null,
      total_reviews: reviewCount,
      average_rating: averageRating,
      completed_orders: completedCount,
      total_orders: totalOrders,
      completion_rate_90d: completionRate90d,
      dispute_rate_90d: disputeRate90d ?? 0,
      stats: statsBlock,
    };

    if (!isStaff) return Response.json(pub);

    const store = {
      completion_rate: successRate,
      dispute_rate_7d: disputeRate7d,
      dispute_rate_30d: disputeRate30d,
      dispute_rate_all: disputeRateAll,
      // The disputed count from the SAME source as the rates (the
      // disputes table) — rate × total can never imply a different
      // number of disputes than this payload reports.
      disputes_total: disputesTotal,
      orders_in_processing: processingCount,
      total_orders: totalOrders,
      completed_orders: completedCount,
      canceled_orders: canceledCount,
      paid_revenue: paidRevenue,
      total_reviews: reviewCount,
      average_rating: averageRating,
    };

    return Response.json({
      ...pub,
      canceled_orders: canceledCount,
      orders_summary: summary,
      order_completion_rate: successRate,
      sales_by_day: salesByDay,
      store,
      seller: store,
    });
  } catch (err) {
    // Graceful fallback for the storefront, but never silent and never
    // asserting facts the server could not read (WS3 R-8): log the
    // failure, and omit `store_open` rather than hard-coding `true` —
    // consumers treat "not explicitly false" as open, so an outage does
    // not falsely close (or falsely open) the store.
    console.error("[store/stats] failed:", err);
    return Response.json({
      store_name: "Account Store One",
      store_description: "",
      support_email: null,
      store_logo_url: null,
      store_banner_url: null,
      support_hours: null,
      total_reviews: 0,
      average_rating: null,
      completed_orders: 0,
      total_orders: 0,
      completion_rate_90d: null,
      dispute_rate_90d: 0,
      stats: null,
    });
  }
}
