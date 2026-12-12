// AccountStoreOne — single order read + action endpoint.
// GET  /api/orders/:id → order (owner or admin only), escrow lazily released.
// POST /api/orders/:id { action, ... } — the ONLY way order state changes:
//   buyer:  pay_wallet | cancel | confirm_receipt | dispute
//           confirm_partial | cancel_remainder
//           (submit_payment is refused — see the case below)
//   admin:  verify_payment (via /api/admin/payments) | deliver | complete |
//           cancel | refund | resolve_dispute | progress | add_proof |
//           deliver_service | deliver_units | cancel_remainder |
//           start_trading | submit_unit | submit_units_bulk |
//           confirm_delivered | resend_delivery

import { after } from "next/server";
import { getSessionContext, unauthorized, forbidden, isDeactivatedManager, type SessionContext } from "@/src/lib/auth-server";
import { prisma } from "@/src/lib/db";
import { flushEmailOutbox } from "@/src/lib/mailer";
import { serializeRow } from "@/src/lib/serialize";
import { orderCode } from "@/src/lib/order-ref";
import {
  ServiceError,
  maybeReleaseEscrow,
  maybeAutoCancelStaleOrder,
  payOrderWithWallet,
  cancelOrder,
  confirmReceipt,
  openDispute,
  deliverManually,
  startTrading,
  submitDeliveryUnits,
  confirmDelivery,
  resendDelivery,
  adminCompleteOrder,
  adminRefundOrder,
  resolveDispute,
  addOrderProgress,
  addDeliveryProof,
  deliverServiceOrder,
  deliverMoreUnits,
  confirmPartialReceipt,
  cancelRemainder,
} from "@/src/lib/order-service";
import { serverError } from "@/src/lib/api-error";

async function loadOrder(id: string) {
  return prisma.order.findUnique({
    where: { id },
    include: {
      product: true,
      dispute: true,
      events: { orderBy: { createdAt: "asc" } },
      review: { select: { id: true } },
      proofs: { orderBy: { createdAt: "asc" } },
      user: { select: { username: true, fullName: true, email: true } },
    },
  });
}

/**
 * Staff standing for order work: full admins always; managers
 * (moderators) only while active — a deactivated (suspended) manager
 * falls back to plain-customer standing on their own orders.
 */
async function hasStaffStanding(ctx: SessionContext): Promise<boolean> {
  const role = ctx.profile.role;
  if (role !== "admin" && role !== "moderator") return false;
  return !(await isDeactivatedManager(ctx));
}

/** Reviewer A S2: a manager's order work never needs the buyer's
 *  delivered secrets in bulk — credential password, 2FA secret and the
 *  raw delivery-data payload are full-admin reads. Managers still
 *  submit deliveries (write path unaffected). */
function stripCredentialsForManager<T extends Record<string, unknown>>(row: T): T {
  const copy: Record<string, unknown> = { ...row };
  delete copy.credential_password;
  delete copy.credentialPassword;
  delete copy.credential_username;
  delete copy.credentialUsername;
  // credential_notes carries every extra unit's login/password/2FA
  // for multi-unit deliveries — same secret class (2026-12-12).
  delete copy.credential_notes;
  delete copy.credentialNotes;
  delete copy.two_factor_secret;
  delete copy.twoFactorSecret;
  delete copy.recovery_email;
  delete copy.recoveryEmail;
  delete copy.delivery_data;
  delete copy.deliveryData;
  return copy as T;
}

function shape(row: Record<string, unknown>) {
  const { product, ...rest } = serializeRow(row);
  // Buyer display name: profile name → profile username → the order's
  // own username snapshot → email prefix. The admin desk must never
  // show "Anonymous" for a buyer who has any of these (orders seeded
  // outside checkout can carry a null username snapshot).
  const profile = (rest.user ?? null) as { username?: string | null; full_name?: string | null; email?: string | null } | null;
  const email = String(rest.customer_email || profile?.email || "");
  const buyer_name =
    profile?.full_name ||
    profile?.username ||
    (rest.username as string | null) ||
    (email.includes("@") ? email.split("@")[0] : null) ||
    "Buyer";
  const buyer_username = profile?.username || (rest.username as string | null) || null;
  return { ...rest, buyer_name, buyer_username, order_number: orderCode(String(row.id ?? "")), products: product };
}

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await getSessionContext(req);
  if (!ctx) return unauthorized();
  const { id } = await params;
  let order = await loadOrder(id).catch(() => null);
  if (!order) return Response.json({ error: "Order not found" }, { status: 404 });
  const isAdmin = await hasStaffStanding(ctx);
  if (!isAdmin && order.userId !== ctx.user.id && order.customerEmail !== ctx.user.email) {
    return forbidden("This order belongs to another customer");
  }
  order = (await maybeReleaseEscrow(order)) as typeof order;
  // Z2U parity: a paid order still undelivered past its promised
  // window auto-cancels (full wallet refund) on read, like the
  // escrow release above.
  order = (await maybeAutoCancelStaleOrder(order)) as typeof order;
  const fresh = await loadOrder(id);
  if (isAdmin && ctx.profile.role !== "admin") {
    return Response.json({
      order: stripCredentialsForManager(shape(fresh as unknown as Record<string, unknown>)),
    });
  }
  // A lazy escrow release on this read may have queued a completion
  // email — flush it under after() so it actually leaves.
  after(() => flushEmailOutbox());
  return Response.json({ order: shape(fresh as unknown as Record<string, unknown>) });
}

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await getSessionContext(req);
  if (!ctx) return unauthorized();
  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  const action = String(body.action || "");
  const isAdmin = await hasStaffStanding(ctx);
  // Money-moving actions (refund, escrow-releasing completion) are
  // FULL-ADMIN only (WS1 finding): managers keep delivery/progress/
  // proof work and dispute resolution that does not move money
  // (replaced / rejected), but they cannot move money through this
  // endpoint, matching the 403 they already get from every money API.
  // Dispute resolution as "refunded" joined the full-admin set by the
  // owner's explicit ruling of 2026-12-09 (problem hunt M4): it credits
  // the buyer's wallet in full, so it is money movement, not order work.
  const isFullAdmin = ctx.profile.role === "admin";
  const uid = ctx.user.id;

  try {
    let result: unknown;
    switch (action) {
      case "submit_payment":
        // R2 (owner ruling 2026-11-01): international store — card +
        // wallet only. The old manual payment submission (send money to
        // a store number, submit a transaction ID) is closed; refuse it
        // explicitly instead of pretending to accept it.
        throw new ServiceError("Manual payments are not accepted — please pay by card or from your wallet balance.", 410);
      case "pay_wallet":
        result = await payOrderWithWallet(id, uid);
        break;
      case "cancel": {
        // Money boundary (Reviewer A S1): cancelling a PAID order
        // refunds the buyer — a manager may cancel unpaid orders, but
        // cancelling someone else's paid order is full-admin work.
        if (!isFullAdmin && isAdmin) {
          const ord = await loadOrder(id).catch(() => null);
          if (ord && ord.userId !== uid && ord.paymentStatus === "paid") {
            return forbidden("Only a full admin can cancel a paid order — it refunds the buyer");
          }
        }
        result = await cancelOrder(id, { userId: uid, isAdmin });
        break;
      }
      case "confirm_receipt":
        result = await confirmReceipt(id, uid);
        break;
      case "dispute":
        result = await openDispute(id, uid, String(body.reason || ""));
        break;
      case "deliver":
        if (!isAdmin) return forbidden();
        result = await deliverManually(id, {
          username: String(body.credential_username || body.username || ""),
          password: String(body.credential_password || body.password || ""),
          notes: body.credential_notes || body.notes,
          twoFactorSecret: body.two_factor_secret || body.twoFactorSecret || undefined,
          recoveryEmail: body.recovery_email || body.recoveryEmail || undefined,
        });
        break;
      case "start_trading":
        if (!isAdmin) return forbidden();
        result = await startTrading(id);
        break;
      case "submit_unit":
        if (!isAdmin) return forbidden();
        result = await submitDeliveryUnits(id, [body.unit ?? body]);
        break;
      case "submit_units_bulk":
        if (!isAdmin) return forbidden();
        result = await submitDeliveryUnits(id, body.units);
        break;
      case "confirm_delivered":
        if (!isAdmin) return forbidden();
        result = await confirmDelivery(id);
        break;
      case "resend_delivery":
        if (!isAdmin) return forbidden();
        result = await resendDelivery(id);
        break;
      case "complete":
        if (!isFullAdmin) return forbidden();
        result = await adminCompleteOrder(id);
        break;
      case "refund":
        if (!isFullAdmin) return forbidden();
        result = await adminRefundOrder(id);
        break;
      case "resolve_dispute": {
        if (!isAdmin) return forbidden();
        // Owner ruling 2026-12-09 (problem hunt M4): a "refunded"
        // resolution credits the buyer's wallet in full — executing it
        // is FULL-ADMIN only. Managers keep the non-money resolutions
        // (replaced / rejected) and full dispute visibility.
        const resolution = body.resolution as "refunded" | "replaced" | "rejected";
        if (resolution === "refunded" && !isFullAdmin) {
          return forbidden("Only a full admin can resolve a dispute with a refund — it credits the buyer's wallet");
        }
        result = await resolveDispute(id, resolution);
        break;
      }
      case "progress":
        if (!isAdmin) return forbidden();
        result = await addOrderProgress(id, String(body.note || ""));
        break;
      case "add_proof":
        if (!isAdmin) return forbidden();
        result = await addDeliveryProof(id, {
          fileUrl: body.file_url || body.fileUrl,
          note: body.note,
          kind: body.kind,
          createdBy: uid,
        });
        break;
      case "deliver_service":
        if (!isAdmin) return forbidden();
        result = await deliverServiceOrder(id, { note: body.note, createdBy: uid });
        break;
      case "deliver_units":
        if (!isAdmin) return forbidden();
        result = await deliverMoreUnits(id, Number(body.units || 1));
        break;
      case "confirm_partial":
        result = await confirmPartialReceipt(id, uid);
        break;
      case "cancel_remainder": {
        // Same money boundary as cancel: a remainder cancel credits
        // the buyer's wallet pro-rata.
        if (!isFullAdmin && isAdmin) {
          const ord = await loadOrder(id).catch(() => null);
          if (ord && ord.userId !== uid && ord.paymentStatus === "paid") {
            return forbidden("Only a full admin can cancel the remainder of a paid order — it refunds the buyer");
          }
        }
        result = await cancelRemainder(id, { userId: uid, isAdmin });
        break;
      }
      default:
        return Response.json({ error: `Unknown action: ${action}` }, { status: 400 });
    }
    const fresh = await loadOrder(id);
    // after(): the flush must survive the response on serverless — a
    // bare fire-and-forget promise can be frozen once the response is
    // sent, leaving queued mail "pending" forever.
    after(() => flushEmailOutbox());
    const managerView = isAdmin && !isFullAdmin;
    return Response.json({
      ok: true,
      result: result ? serializeRow(result as Record<string, unknown>) : null,
      order: fresh
        ? managerView
          ? stripCredentialsForManager(shape(fresh as unknown as Record<string, unknown>))
          : shape(fresh as unknown as Record<string, unknown>)
        : null,
    });
  } catch (err) {
    if (err instanceof ServiceError) return Response.json({ error: err.message }, { status: err.status });
    return serverError("orders:action", err);
  }
}
