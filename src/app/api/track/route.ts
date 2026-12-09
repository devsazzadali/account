// AccountStoreOne — guest order tracking (problem hunt L5, 2026-12-09).
// POST /api/track { code: "AS-XXXXXXXX", email } → the order's public
// status, but ONLY when the supplied email matches the email on the
// order (the checkout email snapshot, or the account email of the
// buyer). The order code alone is never enough: it is printed on
// receipts and invoices, so the email acts as the knowledge factor.
// Responses never include credentials, wallet data or internal fields,
// and a wrong code / wrong email pair answers the same generic 404 so
// the endpoint cannot be used to probe which orders exist.
//
// Abuse control: a small in-process per-IP limiter (10 lookups/minute)
// — the endpoint is read-only and the pair requirement already makes
// enumeration impractical; the limiter is the second belt.

import { prisma } from "@/src/lib/db";
import { orderCode } from "@/src/lib/order-ref";

const hits = new Map<string, { count: number; resetAt: number }>();

function rateLimited(ip: string): boolean {
  const now = Date.now();
  const cur = hits.get(ip);
  if (!cur || cur.resetAt <= now) {
    hits.set(ip, { count: 1, resetAt: now + 60_000 });
    return false;
  }
  cur.count += 1;
  return cur.count > 10;
}

const notFound = () =>
  Response.json(
    { error: "We could not find an order matching that number and email. Check both and try again." },
    { status: 404 },
  );

export async function POST(req: Request) {
  const ip =
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    req.headers.get("x-real-ip") ||
    "unknown";
  if (rateLimited(ip)) {
    return Response.json({ error: "Too many lookups — please wait a minute and try again." }, { status: 429 });
  }

  const body = await req.json().catch(() => ({}));
  const code = String(body.code || "").trim().toUpperCase().replace(/^#/, "");
  const email = String(body.email || "").trim().toLowerCase();
  const hex = code.replace(/^AS-/, "").replace(/[^0-9A-F]/g, "");
  if (hex.length !== 8 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return notFound();
  }

  // The order code is the first 8 hex chars of the order UUID
  // (src/lib/order-ref.ts) — resolve it back to the row.
  const rows = await prisma.$queryRaw<{ id: string }[]>`
    SELECT id FROM orders
    WHERE replace(id::text, '-', '') ILIKE ${hex + "%"}
    LIMIT 2
  `.catch(() => [] as { id: string }[]);
  if (rows.length !== 1) return notFound();

  const order = await prisma.order.findUnique({
    where: { id: rows[0].id },
    include: { product: { select: { title: true } } },
  });
  if (!order) return notFound();

  // Email match: the checkout snapshot first, then the account email.
  let emailOk = (order.customerEmail || "").toLowerCase() === email;
  if (!emailOk && order.userId) {
    const profile = await prisma.profile.findUnique({
      where: { id: order.userId },
      select: { email: true },
    });
    emailOk = (profile?.email || "").toLowerCase() === email;
  }
  if (!emailOk) return notFound();

  return Response.json({
    order: {
      order_number: orderCode(order.id),
      product_title: order.product?.title ?? "Digital product",
      quantity: order.quantity,
      delivered_quantity: order.deliveredQuantity,
      total: Number(order.totalPrice).toFixed(2),
      status: order.status,
      payment_status: order.paymentStatus,
      escrow_state: order.escrowState,
      created_at: order.createdAt.toISOString(),
      paid_at: order.paidAt?.toISOString() ?? null,
      delivered_at: order.deliveredAt?.toISOString() ?? null,
    },
  });
}
