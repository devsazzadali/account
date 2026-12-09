import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ProductDetailsPage } from "@/src/screens/ProductDetailsPage";
import { JsonLd } from "@/src/components/seo/JsonLd";
import { getProductById, getProductRating, getCategoryFaqs, getHomeData } from "@/src/lib/store-data";
import { computePublicStoreStats } from "@/src/lib/store-stats";
import { productJsonLd, breadcrumbJsonLd, OG_IMAGE, SITE_URL } from "@/src/lib/seo";
import { existsSync } from "node:fs";
import path from "node:path";

/**
 * FIX-3 (2026-12-05, WS10): the og:image must be an ABSOLUTE URL pointing
 * at a file that actually exists. Product.image values are site-relative
 * (/covers/z2u/…); when the cover file is absent from public/ (or the
 * value is empty), fall back to the site OG image (a generated route
 * that always exists) — never emit a relative or dead og:image.
 */
function ogImageFor(image: string | null): string {
  if (image) {
    if (/^https?:\/\//.test(image)) return image;
    const rel = image.replace(/^\//, "");
    if (existsSync(path.join(process.cwd(), "public", rel))) {
      return `${SITE_URL}/${rel}`;
    }
  }
  return `${SITE_URL}${OG_IMAGE}`;
}

// Product data must be fresh (stock/price) — render per request.
export const dynamic = "force-dynamic";

type Props = { params: Promise<{ id: string }> };

function cleanDescription(description: string | null): string {
  return (description ?? "").split("--- Properties ---")[0].trim();
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const product = await getProductById(id);

  if (!product) {
    return {
      title: "Product Not Found",
      description:
        "This product is no longer available on Account Store One. Browse the store for verified premium accounts and subscriptions.",
      robots: { index: false, follow: true },
    };
  }

  // WS7-17: the meta/JSON-LD description is composed from structured
  // fields — the raw imported description is a spec fragment ("Works
  // on: Windows / Instantly Delivery / 30 Days") and must never be what
  // Google or a shared link shows.
  const raw = `Buy ${product.title}${product.category ? ` (${product.category})` : ""} from Account Store One — a single verified seller. Delivered personally into your order vault, with escrow buyer protection on every order.`;
  const description = raw.length > 160 ? `${raw.slice(0, 157)}...` : raw;
  const title = `${product.title} — Buy Online`;

  return {
    title,
    description,
    keywords: product.category
      ? [product.title, product.category, "buy account", "escrow protected"]
      : undefined,
    alternates: { canonical: `/product/${product.id}` },
    openGraph: {
      title: `${product.title} | Account Store One`,
      description,
      url: `/product/${product.id}`,
      // Page-level openGraph replaces the layout's in Next 15 — always
      // set images explicitly, falling back to the site OG image.
      images: [{ url: ogImageFor(product.image), alt: product.title }],
    },
    twitter: {
      card: "summary_large_image",
      title: `${product.title} | Account Store One`,
      description,
      images: [ogImageFor(product.image)],
    },
  };
}

export default async function ProductPage({ params }: Props) {
  const { id } = await params;
  const product = await getProductById(id);
  if (!product) notFound();

  const rating = await getProductRating(product.id);
  const faqs = await getCategoryFaqs(product.category);
  // M10: the seller trust card's figures, computed server-side so the
  // SSR HTML carries the real aggregates (the card still refreshes
  // from /api/store/stats in the browser).
  const storeStats = await computePublicStoreStats().catch(() => null);
  // Related items (premium redesign 2026-12-05): same-category
  // products from the home data set, best sellers first, self
  // excluded — real catalog data only, capped at one rail of 8.
  // The data set must cover the WHOLE catalog (same 500 cap as the
  // home/shop pages): at 60, any product whose category-mates rank
  // below #60 in display order silently got an empty rail (nav audit
  // 2026-12-05 — ZEVO IPTV's siblings rank 186–189 of 189).
  const home = await getHomeData(500);
  const related = home.products
    .filter((p) => p.id !== product.id && p.category === product.category)
    .sort((a, b) => b.salesCount - a.salesCount)
    .slice(0, 8);

  const crumbs: { name: string; path: string }[] = [
    { name: "Store", path: "/" },
  ];
  if (product.category) {
    // Category deep link (problem hunt L1, 2026-12-09): the catalog
    // honours ?category=<Name>, so the crumb lands on this product's
    // category view of the shop.
    crumbs.push({ name: product.category, path: `/product?category=${encodeURIComponent(product.category)}` });
  }
  crumbs.push({ name: product.title, path: `/product/${product.id}` });

  return (
    <>
      <JsonLd
        data={[
          productJsonLd({
            id: product.id,
            title: product.title,
            description: `Buy ${product.title}${product.category ? ` (${product.category})` : ""} from Account Store One — a single verified seller. Delivered personally into your order vault, with escrow buyer protection on every order.`,
            image: product.image,
            price: product.price,
            stock: product.stock,
            category: product.category,
            rating: rating.count > 0 ? rating : null,
          }),
          breadcrumbJsonLd(crumbs),
        ]}
      />
      <ProductDetailsPage
        initialProduct={{
          id: product.id,
          title: product.title,
          salesCount: product.salesCount,
          price: product.price,
          image: product.image ?? "",
          badge: product.badge ?? "",
          description: product.description ?? "",
          stock: product.stock,
          category: product.category ?? undefined,
          deliveryEtaHours: product.deliveryEtaHours,
          minQuantity: product.minQuantity,
          specs: product.specs,
          variants: product.variants,
          fulfilmentType: product.fulfilmentType,
          warrantyDays: product.warrantyDays,
        }}
        rating={rating.count > 0 ? rating : null}
        faqs={faqs}
        related={related}
        storeStats={storeStats}
      />
    </>
  );
}
