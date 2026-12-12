// AccountStoreOne — order creation + own-orders list.
// POST /api/orders { product_id, quantity, customer_email?, payment_method? }
//   Creates the order (stock reserved server-side). If payment_method is
//   "wallet", the wallet is charged in the same flow and delivery attempted.
// GET  /api/orders → the signed-in user's orders (admins: all, ?limit=).

import { after } from "next/server";
import { Prisma } from "@prisma/client";
import { getSessionContext, unauthorized, isResponse, requireAdmin } from "@/src/lib/auth-server";
import { createOrder, maybeReleaseEscrow, maybeAutoCancelStaleOrder, ServiceError } from "@/src/lib/order-service";
import { serverError } from "@/src/lib/api-error";
import { flushEmailOutbox } from "@/src/lib/mailer";
import { prisma } from "@/src/lib/db";
import { serializeRow, serializeRows } from "@/src/lib/serialize";
import { orderCode } from "@/src/lib/order-ref";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function orderResponse(orderId: string, status: number) {
  const withProduct = await prisma.order.findUnique({ where: { id: orderId }, include: { product: true } });
  const shaped = serializeRow(withProduct as unknown as Record<string, unknown>);
  const { product, ...rest } = shaped;
  // after(): the flush must survive the response on serverless — a
  // bare fire-and-forget promise can be frozen once the response is
  // sent, leaving queued mail "pending" forever.
  after(() => flushEmailOutbox());
  return Response.json({ order: { ...rest, order_number: orderCode(orderId), products: product } }, { status });
}

/** The existing order for an idempotency key, shaped as a replay
 *  response — or an error response if the key belongs to another buyer. */
async function replayResponse(key: string, userId: string) {
  const existing = await prisma.order.findUnique({ where: { idempotencyKey: key }, select: { id: true, userId: true } });
  if (!existing) return null;
  if (existing.userId !== userId) {
    return Response.json({ error: "This checkout key was already used by another account" }, { status: 409 });
  }
  return orderResponse(existing.id, 200);
}

export async function POST(req: Request) {
  const ctx = await getSessionContext(req);
  if (!ctx) return unauthorized("Please sign in to place an order");
  // Defence in depth (WS5): the sign-in gate already keeps unverified
  // addresses out, but an order must never ride on an unverified
  // session that predates or bypasses it. Staff roles are exempt —
  // their accounts are provisioned by an admin, not self-registered.
  if (ctx.profile.role === "user" && !ctx.user.emailVerified) {
    return Response.json(
      { error: "Please verify your email address before placing an order. Enter the 6-digit code we sent to your inbox from the sign-in screen." },
      { status: 403 },
    );
  }
  // WS15-F1: Idempotency-Key header (also accepted in the JSON body for
  // non-browser API clients). orders.idempotency_key is a UUID column,
  // so a malformed key is rejected instead of failing the insert.
  const body = await req.json().catch(() => ({}));
  const rawKey = req.headers.get("idempotency-key") || body.idempotency_key || body.idempotencyKey || null;
  const idempotencyKey = rawKey ? String(rawKey) : undefined;
  if (idempotencyKey && !UUID_RE.test(idempotencyKey)) {
    return Response.json({ error: "Idempotency-Key must be a UUID" }, { status: 400 });
  }
  try {
    // Replay fast path: same key + same buyer → the existing order,
    // 200, with no new order, debit or reservation.
    if (idempotencyKey) {
      const replay = await replayResponse(idempotencyKey, ctx.user.id);
      if (replay) return replay;
    }
    const wantsWallet = body.payment_method === "wallet" || body.paymentMethod === "wallet" || body.payWithWallet === true || body.pay_with_wallet === true;
    // WS15-F2: wallet payment runs INSIDE createOrder's transaction —
    // create + pay commit together or not at all. Free orders settle
    // inside createOrder too and never touch the wallet rail.
    const order = await createOrder({
      userId: ctx.user.id,
      username: ctx.profile.username || ctx.user.email.split("@")[0],
      email: ctx.user.email,
      productId: String(body.product_id || body.productId || ""),
      quantity: Number(body.quantity || 1),
      // Reviewer A S4-11: the recorded customer email is ALWAYS the
      // session account's — a client-supplied value could plant this
      // order into another account's order list (reads scope by
      // customerEmail as well as userId).
      customerEmail: ctx.user.email,
      variantLabel: body.variant_label || body.variantLabel || undefined,
      couponCode: body.coupon_code || body.couponCode || undefined,
      intakeData: body.intake_data ?? body.intakeData,
      idempotencyKey,
      payWithWallet: wantsWallet,
    });
    return await orderResponse(order.id, 201);
  } catch (err) {
    // Lost a same-key race: the unique index rejected our insert while
    // a concurrent twin committed. That is a replay, not a failure.
    if (idempotencyKey && err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      const replay = await replayResponse(idempotencyKey, ctx.user.id).catch(() => null);
      if (replay) return replay;
    }
    if (err instanceof ServiceError) return Response.json({ error: err.message }, { status: err.status });
    return serverError("orders:create", err);
  }
}

export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  if (sp.get("scope") === "admin") {
    const gate = await requireAdmin(req);
    if (isResponse(gate)) return gate;
    const orders = await prisma.order.findMany({
      orderBy: { createdAt: "desc" },
      take: Math.min(Number(sp.get("limit") || 100), 500),
      include: { product: true },
    });
    const released = await Promise.all(orders.map((o) => maybeReleaseEscrow(o)));
    // Z2U parity: the same read also sweeps paid-but-undelivered
    // orders past their promised window into auto-cancel + refund.
    const swept = await Promise.all(released.map((o) => maybeAutoCancelStaleOrder(o)));
    let rows: Record<string, unknown>[] = serializeRows(swept as unknown as Record<string, unknown>[]).map((r) => ({ ...r, order_number: orderCode(String(r.id)) }));
    if ((gate as { profile?: { role?: string } }).profile?.role !== "admin") {
      // Reviewer A S2: managers never receive delivered credentials,
      // 2FA secrets or raw delivery payloads in list reads either.
      rows = rows.map((r) => {
        const copy = { ...r };
        delete copy.credential_password;
        delete copy.credential_username;
        delete copy.credential_notes;
        delete copy.two_factor_secret;
        delete copy.recovery_email;
        delete copy.delivery_data;
        return copy;
      });
    }
    after(() => flushEmailOutbox());
    return Response.json({ orders: rows });
  }
  const ctx = await getSessionContext(req);
  if (!ctx) return unauthorized();
  const orders = await prisma.order.findMany({
    where: { OR: [{ userId: ctx.user.id }, { customerEmail: ctx.user.email }] },
    orderBy: { createdAt: "desc" },
    take: 100,
    include: { product: true },
  });
  const released = await Promise.all(orders.map((o) => maybeReleaseEscrow(o)));
  const swept = await Promise.all(released.map((o) => maybeAutoCancelStaleOrder(o)));
  const shaped = serializeRows(swept as unknown as Record<string, unknown>[]).map((r) => {
    const { product, ...rest } = r;
    return { ...rest, order_number: orderCode(String(r.id)), products: product };
  });
  // A lazy escrow release on this read may have queued a completion
  // email — flush it under after() so it actually leaves.
  after(() => flushEmailOutbox());
  return Response.json({ orders: shaped });
}
