// AccountStoreOne — admin payment-verification queue.
// GET  /api/admin/payments?status=pending → manual payment submissions
//      (order payments + wallet top-ups) awaiting review.
// POST /api/admin/payments { id, approve, note? } → verify or reject.
//      FULL ADMIN ONLY (requireAdminStrict): payments are money —
//      managers (moderators) can neither list nor review claims.
//      Top-up approval is exactly-once by construction: the claim's
//      status flip is a conditional compare-and-set inside one
//      transaction with the wallet credit + ledger row + audit event
//      (see reviewTopupClaim in src/lib/manual-payments.ts). Order-
//      purpose claims keep the legacy order-service review path.

import { after } from "next/server";
import { requireAdminStrict, isResponse } from "@/src/lib/auth-server";
import { prisma } from "@/src/lib/db";
import { serializeRows, serializeRow } from "@/src/lib/serialize";
import { reviewPaymentRequest, ServiceError } from "@/src/lib/order-service";
import { reviewTopupClaim, PaymentClaimError } from "@/src/lib/manual-payments";
import { flushEmailOutbox } from "@/src/lib/mailer";

export async function GET(req: Request) {
  const gate = await requireAdminStrict(req); // Fix Round 7: settings/payment config are full-admin only (no moderator access)
  if (isResponse(gate)) return gate;
  const status = new URL(req.url).searchParams.get("status") || "pending";
  const rows = await prisma.paymentRequest.findMany({
    where: { status },
    orderBy: { createdAt: "asc" },
    take: 200,
  });
  // Enrich with order titles / user emails for the review UI.
  const enriched = await Promise.all(
    rows.map(async (r) => {
      const base = serializeRow(r as unknown as Record<string, unknown>);
      let orderTitle: string | null = null;
      let userEmail: string | null = null;
      if (r.orderId) {
        const o = await prisma.order.findUnique({ where: { id: r.orderId }, include: { product: { select: { title: true } } } });
        orderTitle = o?.product?.title ?? null;
        userEmail = o?.customerEmail ?? null;
      }
      if (r.userId) {
        const p = await prisma.profile.findUnique({ where: { id: r.userId }, select: { email: true, username: true } });
        userEmail = userEmail || p?.email || null;
        (base as Record<string, unknown>).username = p?.username ?? null;
      }
      return { ...base, order_title: orderTitle, user_email: userEmail };
    }),
  );
  return Response.json({ payment_requests: enriched });
}

export async function POST(req: Request) {
  const gate = await requireAdminStrict(req); // Fix Round 7: settings/payment config are full-admin only (no moderator access)
  if (isResponse(gate)) return gate;
  const body = await req.json().catch(() => ({}));
  try {
    const id = String(body.id || "");
    const existing = id ? await prisma.paymentRequest.findUnique({ where: { id }, select: { purpose: true } }) : null;
    const updated =
      existing?.purpose === "topup"
        ? await reviewTopupClaim(
            { id: gate.user.id, email: gate.profile.email || gate.user.email || null },
            id,
            !!body.approve,
            body.note,
          )
        : await reviewPaymentRequest(id, !!body.approve, body.note);
    after(() => flushEmailOutbox());
    return Response.json({ ok: true, payment_request: serializeRow(updated as unknown as Record<string, unknown>) });
  } catch (err) {
    if (err instanceof ServiceError) return Response.json({ error: err.message }, { status: err.status });
    if (err instanceof PaymentClaimError) return Response.json({ error: err.message }, { status: err.status });
    return Response.json({ error: err instanceof Error ? err.message : "Review failed" }, { status: 500 });
  }
}
