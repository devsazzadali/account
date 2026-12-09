// AccountStoreOne — /category/<slug> deep links (problem hunt L1,
// 2026-12-09). The conventional category URL 404'd while the catalog
// lives on /product with the category carried as a query param. This
// handler resolves the slug to the category's real name (the catalog
// filters by name) and redirects there; an unknown slug lands on the
// full catalog rather than an error page.

import { NextResponse } from "next/server";
import { prisma } from "@/src/lib/db";

export const dynamic = "force-dynamic";

function slugify(name: string): string {
  return name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export async function GET(
  req: Request,
  { params }: { params: Promise<{ slug: string }> },
) {
  const { slug } = await params;
  const wanted = decodeURIComponent(slug || "").toLowerCase();
  const base = new URL(req.url).origin;

  let name: string | null = null;
  try {
    const bySlug = await prisma.category.findFirst({
      where: { slug: { equals: wanted, mode: "insensitive" } },
      select: { name: true },
    });
    if (bySlug) {
      name = bySlug.name;
    } else {
      // Fall back to matching the slugified category name (categories
      // whose slug column was never populated still get a working
      // deep link).
      const all = await prisma.category.findMany({ select: { name: true } });
      name = all.find((c) => slugify(c.name) === wanted)?.name ?? null;
    }
  } catch {
    name = null;
  }

  const dest = name
    ? `${base}/product?category=${encodeURIComponent(name)}`
    : `${base}/product`;
  return NextResponse.redirect(dest, 308);
}
