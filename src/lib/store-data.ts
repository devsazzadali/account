// AccountStoreOne — server-side store data layer (Prisma / Neon).
//
// SERVER ONLY: imports the Prisma client (src/lib/db.ts) and must never be
// imported from a client component. Every function is failure-tolerant —
// if the database is unreachable or still empty (live data migration is a
// separate phase), it returns empty results so pages render their static
// shell instead of crashing.

import { cache } from "react";
import { prisma } from "./db";
import type {
  HomeData,
  ProductRating,
  StoreCategory,
  StoreProduct,
  StoreReview,
} from "./store-types";

type ProductRow = Awaited<ReturnType<typeof prisma.product.findFirst>>;

// Fix Round 6 (video-gap #3): the server-side storefront reads apply
// the same listing-expiry rule as the generic API scope — an expired
// listing is not sold, listed, or sitemap-indexed anywhere. (This SSR
// layer previously bypassed the rule entirely and kept rendering
// expired products with a Buy Now button.)
const notExpired = () => ({
  OR: [{ listingExpiresAt: null }, { listingExpiresAt: { gt: new Date() } }],
});

function toStoreProduct(
  row: NonNullable<ProductRow>,
  schema: { key: string; label: string }[] = [],
  salesCount = 0,
  rating: { count: number; average: number } | null = null
): StoreProduct {
  const rawSpecs =
    row.specs && typeof row.specs === "object" && !Array.isArray(row.specs)
      ? (row.specs as Record<string, unknown>)
      : {};
  const labelFor = (key: string) =>
    schema.find((f) => f.key === key)?.label ||
    key.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
  return {
    id: row.id,
    title: row.title,
    price: Number(row.price),
    image: row.image,
    stock: row.stock,
    category: row.category,
    badge: row.badge,
    salesCount,
    description: row.description,
    createdAt: row.createdAt.toISOString(),
    deliveryEtaHours: row.deliveryEtaHours,
    minQuantity: row.minQuantity,
    specs: Object.entries(rawSpecs)
      .filter(([, v]) => v !== null && v !== undefined && String(v).trim() !== "")
      .map(([key, v]) => ({ key, label: labelFor(key), value: String(v) })),
    variants: Array.isArray(row.variants)
      ? (row.variants as { label: string; priceDelta: number; stock?: number | null }[])
      : [],
    fulfilmentType: row.fulfilmentType,
    warrantyDays: row.warrantyDays,
    rating,
  };
}

/** Real per-product review aggregates (visible reviews only) for a set
 *  of product ids — one grouped query for the whole listing, so cards
 *  can show a rating that comes from the reviews table and nothing
 *  else. Products without reviews are absent from the map. */
async function ratingsForProducts(
  ids: string[],
): Promise<Map<string, { count: number; average: number }>> {
  const map = new Map<string, { count: number; average: number }>();
  if (ids.length === 0) return map;
  try {
    const rows = await prisma.review.groupBy({
      by: ["productId"],
      where: { productId: { in: ids }, isHidden: false },
      _count: true,
      _avg: { rating: true },
    });
    for (const r of rows) {
      if (r.productId) {
        map.set(r.productId, { count: r._count, average: r._avg.rating ?? 0 });
      }
    }
  } catch {
    // Ratings are decoration on real data — if the aggregate fails the
    // listing still renders, just without rating rows.
  }
  return map;
}

/** REAL per-product sales counts: units sold (sum of order quantities)
 *  over orders that were actually paid in THIS store. One grouped query
 *  for a set of product ids. This is the only sales counter the
 *  storefront may show — the imported `products.sold` column is another
 *  marketplace's history and is never displayed (owner decision
 *  2026-12-05). Products with no paid orders are absent from the map. */
async function salesForProducts(
  ids: string[],
): Promise<Map<string, number>> {
  const map = new Map<string, number>();
  if (ids.length === 0) return map;
  try {
    const rows = await prisma.order.groupBy({
      by: ["productId"],
      where: {
        productId: { in: ids },
        OR: [{ paymentStatus: "paid" }, { status: "Completed" }],
      },
      _sum: { quantity: true },
    });
    for (const r of rows) {
      if (r.productId) map.set(r.productId, r._sum.quantity ?? 0);
    }
  } catch {
    // Sales proof is decoration on real data — a failed aggregate
    // renders no counters rather than invented ones.
  }
  return map;
}

async function schemaForCategory(name: string | null) {
  if (!name) return [];
  try {
    const cat = await prisma.category.findFirst({ where: { name } });
    return Array.isArray(cat?.attributeSchema)
      ? (cat.attributeSchema as { key: string; label: string }[])
      : [];
  } catch {
    return [];
  }
}

/** Home page data: latest products, categories, recent reviews. */
export async function getHomeData(limit = 30): Promise<HomeData> {
  try {
    const [products, categories, reviews] = await Promise.all([
      prisma.product.findMany({
        where: { isActive: true, AND: [notExpired()] },
        // Fix Round 6 (video-gap #9): storefront display order is the
        // admin-set sort_order; newest first only breaks ties.
        orderBy: [{ sortOrder: "asc" }, { createdAt: "desc" }],
        take: limit,
      }),
      prisma.category.findMany({ orderBy: { name: "asc" } }),
      prisma.review.findMany({
        where: { isHidden: false },
        orderBy: { createdAt: "desc" },
        take: 6,
      }),
    ]);
    const [ratings, sales] = await Promise.all([
      ratingsForProducts(products.map((p) => p.id)),
      salesForProducts(products.map((p) => p.id)),
    ]);
    return {
      products: products.map((p) => toStoreProduct(p, [], sales.get(p.id) ?? 0, ratings.get(p.id) ?? null)),
      categories: categories.map(
        (c): StoreCategory => ({ id: c.id, name: c.name, slug: c.slug }),
      ),
      reviews: reviews.map(
        (r): StoreReview => ({
          id: r.id,
          username: r.username,
          rating: r.rating,
          comment: r.comment,
          createdAt: r.createdAt.toISOString(),
          imported: r.orderId == null,
        }),
      ),
    };
  } catch (err) {
    console.error("[store-data] getHomeData failed, serving empty shell:", err);
    return { products: [], categories: [], reviews: [] };
  }
}

/** Single product by id, or null when missing / DB unavailable.
 *  Wrapped in React cache() so generateMetadata + the page share one
 *  query per request. */
export const getProductById = cache(async function getProductById(
  id: string,
): Promise<StoreProduct | null> {
  if (!id) return null;
  try {
    const row = await prisma.product.findUnique({ where: { id } });
    if (!row || !row.isActive) return null;
    // Fix Round 6: an expired listing's product page is gone too.
    if (row.listingExpiresAt && row.listingExpiresAt.getTime() <= Date.now()) return null;
    // Real sales count from this store's paid orders (same helper the
    // home/catalog uses, so every surface agrees). The `sold` column is
    // imported history from another marketplace — never shown.
    const sales = await salesForProducts([id]);
    const ratings = await ratingsForProducts([id]);
    return toStoreProduct(
      row,
      await schemaForCategory(row.category),
      sales.get(id) ?? 0,
      ratings.get(id) ?? null,
    );
  } catch (err) {
    // e.g. a malformed (non-uuid) id makes Postgres reject the query —
    // treat any failure as "not found" for rendering purposes.
    console.error("[store-data] getProductById failed:", err);
    return null;
  }
});

/** Aggregate review rating for one product (for JSON-LD / metadata). */
export const getProductRating = cache(async function getProductRating(
  productId: string,
): Promise<ProductRating> {
  try {
    const agg = await prisma.review.aggregate({
      where: { productId, isHidden: false },
      _count: true,
      _avg: { rating: true },
    });
    return { count: agg._count, average: agg._avg.rating ?? 0 };
  } catch (err) {
    console.error("[store-data] getProductRating failed:", err);
    return { count: 0, average: 0 };
  }
});

/** FAQ entries an admin has stored on the product's category
 *  (categories.faq_data: [{ q, a }] / [{ question, answer }]). The
 *  product page renders its FAQ tab only when this returns entries —
 *  with none stored, there is no tab rather than invented questions. */
export async function getCategoryFaqs(
  categoryName: string | null,
): Promise<{ q: string; a: string }[]> {
  if (!categoryName) return [];
  try {
    const cat = await prisma.category.findFirst({ where: { name: categoryName } });
    if (!Array.isArray(cat?.faqData)) return [];
    return (cat.faqData as Record<string, unknown>[])
      .map((f) => ({
        q: String(f?.q ?? f?.question ?? "").trim(),
        a: String(f?.a ?? f?.answer ?? "").trim(),
      }))
      .filter((f) => f.q && f.a);
  } catch {
    return [];
  }
}

/** All product ids + timestamps, for the sitemap. Empty on any failure. */
export async function getSitemapProducts(): Promise<
  { id: string; createdAt: Date }[]
> {
  try {
    return await prisma.product.findMany({
      where: { isActive: true, AND: [notExpired()] },
      select: { id: true, createdAt: true },
      orderBy: { createdAt: "desc" },
    });
  } catch (err) {
    console.error("[store-data] getSitemapProducts failed:", err);
    return [];
  }
}
