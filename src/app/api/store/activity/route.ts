// AccountStoreOne — public activity feed data: the latest REAL paid orders
// (product title + timestamp). Usernames are masked HERE, server-side
// (WS7-16): the feed is public, and a buyer's full username next to what
// they bought is exactly what the reviews section already treats as
// private. Only orders whose payment was verified count as purchases.

import { prisma } from "@/src/lib/db";

/** "imran35" → "imr***35" — same spirit as the review-name masking. */
function maskUsername(name: string): string {
  const n = name.trim();
  if (n.length <= 3) return `${n.charAt(0)}***`;
  if (n.length <= 5) return `${n.slice(0, 2)}***${n.slice(-1)}`;
  return `${n.slice(0, 3)}***${n.slice(-2)}`;
}

export async function GET() {
  try {
    const orders = await prisma.order.findMany({
      where: { paymentStatus: "paid" },
      orderBy: { createdAt: "desc" },
      take: 8,
      select: { id: true, username: true, createdAt: true, product: { select: { title: true } } },
    });
    return Response.json({
      activities: orders.map((o) => ({
        id: o.id,
        username: o.username ? maskUsername(o.username) : "Someone",
        product_title: o.product?.title || "a product",
        created_at: o.createdAt.toISOString(),
      })),
    });
  } catch (err) {
    // Graceful empty feed for the storefront, but never silent (WS3 R-8):
    // a DB outage must be visible in logs, not disguised as "no sales".
    console.error("[store/activity] failed:", err);
    return Response.json({ activities: [] });
  }
}
