// AccountStoreOne — order / payment / escrow / delivery state machine.
//
// THE money truth of the store. One canonical amount field: orders.total_price.
// States:
//   status (fulfilment): New Order → PREPARING → Delivering → Completed
//                        (+ Canceled | Refunded | Disputed)
//   paymentStatus:       unpaid → pending_verification → paid → refunded
//   escrowState:         pending_payment → in_escrow → completed |
//                        disputed | refunded
// Escrow story (honest, code-backed): once payment is verified the funds are
// "held" (escrowState=in_escrow). The confirm window runs from DELIVERY
// (Z2U parity, 2026-12-05): escrowHoldUntil is extended to deliveredAt + 72h
// when an order is first delivered. Funds are released when the buyer
// confirms receipt, an admin completes the order, or the 72h hold lapses
// after delivery (lazy release on read). A dispute freezes the order until
// an admin resolves it (refund to wallet, redeliver, or reject). Disputes
// close 72h after delivery, and a paid order still undelivered at
// paidAt + delivery ETA + 24h is auto-cancelled with a full wallet refund
// (see order-windows.ts for the shared clocks).
//
// All money movements are Prisma transactions. Wallet movements always write
// a wallet_transactions ledger row in the same transaction.

import crypto from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma, withTx } from "./db";
import {
  queueOrderReceived,
  queueAdminNewOrder,
  queuePaymentConfirmed,
  queueProcessingStarted,
  queueDelivered,
  queueOrderCompleted,
  queueOrderCancelled,
  queueRefundIssued,
  queueDisputeOpened,
  queueAdminDisputeAlert,
  queueDisputeOutcome,
  queueAdminLowStock,
} from "./mailer";
import { LOW_STOCK_THRESHOLD } from "./email-templates";
import { orderCode } from "./order-ref";
import { getServiceFeeUsd } from "./settings-store";
import {
  ESCROW_HOLD_MS,
  AUTO_CANCEL_GRACE_MS,
  autoCancelDeadlineFor,
  disputeDeadlineFor,
  disputeWindowClosed,
  escrowHoldUntilFor,
} from "./order-windows";

/** Fallback service fee (USD) — the historical charge. The LIVE fee is
 *  the admin-configurable `service_fee_usd` setting (getServiceFeeUsd);
 *  each order stores the fee it was charged in orders.service_fee and
 *  refunds/reports/invoices read THAT, never the live setting. */
export const SERVICE_FEE = 0.5;
// ESCROW_HOLD_MS (72h) is imported from order-windows.ts — the shared
// buyer-protection clocks, so the countdown the buyer sees on the
// order page is the deadline this module enforces.

type Tx = Prisma.TransactionClient;

// ─── Audit trail (P1) ────────────────────────────────────────────────────
// Every state transition writes an order_events row in the SAME
// transaction, so the timeline in Order Details can never disagree with
// the order's real state.
async function logOrderEvent(
  tx: Tx,
  orderId: string,
  actor: "buyer" | "admin" | "system" | "stripe",
  event: string,
  detail?: string,
) {
  await tx.orderEvent.create({ data: { orderId, actor, event, detail: detail || null } });
}

// ─── Derived stock (P2) ─────────────────────────────────────────────────
// For products with useInventoryStock, products.stock is a DERIVED CACHE:
//   available inventory units − units reserved by unpaid orders.
// It is recomputed after every mutation that can change either input, so
// the storefront, checkout and admin always read ONE stock number.
export async function syncDerivedStock(tx: Tx, productId: string | null | undefined) {
  if (!productId) return;
  const product = await tx.product.findUnique({ where: { id: productId }, select: { useInventoryStock: true, fulfilmentType: true } });
  // SERVICE products always use the plain stock counter (no inventory).
  if (!product?.useInventoryStock || product.fulfilmentType === "service") return;
  const [available, reserved] = await Promise.all([
    tx.inventory.count({ where: { productId, status: "available" } }),
    tx.order.aggregate({
      where: {
        productId,
        paymentStatus: { in: ["unpaid", "pending_verification"] },
        status: { notIn: ["Canceled", "Refunded"] },
      },
      _sum: { quantity: true },
    }),
  ]);
  const stock = Math.max(0, available - (reserved._sum.quantity || 0));
  await tx.product.update({ where: { id: productId }, data: { stock } });
}

// ─── Low-stock admin alert (email) ───────────────────────────────────
// Fires ONCE per crossing: when a product's available inventory drops
// from above LOW_STOCK_THRESHOLD to at/below it, the admins get one
// warning email (see mailer.queueAdminLowStock). Restocking above the
// threshold re-arms the warning. Inventory-derived products only —
// SERVICE products hold no inventory by design.
async function maybeQueueLowStock(tx: Tx, productId: string | null | undefined, availableBefore: number, availableAfter: number) {
  if (!productId) return;
  if (!(availableBefore > LOW_STOCK_THRESHOLD && availableAfter <= LOW_STOCK_THRESHOLD)) return;
  const product = await tx.product.findUnique({
    where: { id: productId },
    select: { id: true, title: true, fulfilmentType: true, useInventoryStock: true },
  });
  if (product && product.useInventoryStock && product.fulfilmentType !== "service") {
    await queueAdminLowStock(tx, product, availableAfter);
    await notifyAdmins(
      tx,
      availableAfter <= 0 ? "Out of stock" : "Low stock",
      `${product.title} — ${Math.max(0, availableAfter)} deliverable unit(s) left.`,
      "alert",
    );
  }
}

// ─── Variants (P2) ───────────────────────────────────────────────────────
export interface ProductVariant {
  label: string;
  priceDelta: number;
  stock?: number | null;
}

export function parseVariants(raw: unknown): ProductVariant[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((v): v is Record<string, unknown> => !!v && typeof v === "object")
    .map((v) => ({
      label: String(v.label || "").trim(),
      priceDelta: Number(v.priceDelta ?? v.price_delta ?? 0) || 0,
      stock: v.stock === null || v.stock === undefined ? null : Number(v.stock),
    }))
    .filter((v) => v.label.length > 0);
}

async function adjustVariantStock(tx: Tx, product: { id: string; variants: unknown; useInventoryStock: boolean }, label: string | null, delta: number) {
  if (!label || product.useInventoryStock) return;
  const variants = parseVariants(product.variants);
  const idx = variants.findIndex((v) => v.label === label);
  if (idx < 0 || variants[idx].stock === null || variants[idx].stock === undefined) return;
  variants[idx].stock = Math.max(0, (variants[idx].stock as number) + delta);
  await tx.product.update({ where: { id: product.id }, data: { variants: variants as unknown as Prisma.InputJsonValue } });
}

// ─── Coupons (P5) ────────────────────────────────────────────────────────
// Validation + pricing are server-side only. A redemption is consumed at
// order creation and released again if the order is canceled/refunded.
export async function priceCoupon(
  tx: Tx,
  code: string,
  userId: string,
  product: { id: string; category: string | null },
  subtotal: Prisma.Decimal,
): Promise<{ coupon: NonNullable<Awaited<ReturnType<typeof prisma.coupon.findUnique>>>; discount: Prisma.Decimal }> {
  const coupon = await tx.coupon.findUnique({ where: { code: code.trim().toUpperCase() } });
  if (!coupon || !coupon.isActive) throw new ServiceError("This coupon code is not valid", 422);
  if (coupon.expiresAt && coupon.expiresAt.getTime() < Date.now()) throw new ServiceError("This coupon has expired", 422);
  if (coupon.maxUses !== null && coupon.usedCount >= coupon.maxUses) throw new ServiceError("This coupon has reached its usage limit", 422);
  if (coupon.scope === "product" && coupon.productId !== product.id) throw new ServiceError("This coupon does not apply to this product", 422);
  if (coupon.scope === "category" && coupon.category !== product.category) throw new ServiceError("This coupon does not apply to this category", 422);
  if (coupon.minSpend && subtotal.lt(dec(coupon.minSpend))) {
    throw new ServiceError(`This coupon needs a minimum spend of $${dec(coupon.minSpend).toFixed(2)}`, 422);
  }
  const priorUses = await tx.order.count({
    where: { userId, couponCode: coupon.code, status: { notIn: ["Canceled"] } },
  });
  if (priorUses >= coupon.perUserLimit) throw new ServiceError("You have already used this coupon", 422);
  let discount = coupon.type === "percent" ? subtotal.mul(dec(coupon.value)).div(100) : dec(coupon.value);
  if (discount.gt(subtotal)) discount = subtotal;
  discount = discount.toDecimalPlaces(2);
  return { coupon, discount };
}

// ─── Service intake (fulfilment types) ─────────────────────────────────
// SERVICE products collect buyer details at checkout, BEFORE payment
// (Z2U's rule: the buyer bears the risk of the details they enter). The
// fields come from the category's intake_schema; required answers are
// validated here, server-side — the client form is only a convenience.
export interface IntakeField {
  key: string;
  label: string;
  type: string; // text | number | select | boolean | textarea
  required: boolean;
  options?: string[];
}

function parseIntakeSchema(raw: unknown): IntakeField[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((f): f is Record<string, unknown> => !!f && typeof f === "object")
    .map((f) => ({
      key: String(f.key || "").trim(),
      label: String(f.label || f.key || "").trim(),
      type: ["text", "number", "select", "boolean", "textarea"].includes(String(f.type)) ? String(f.type) : "text",
      required: f.required === true,
      options: Array.isArray(f.options) ? f.options.map((o) => String(o)) : undefined,
    }))
    .filter((f) => f.key.length > 0);
}

async function intakeSchemaForCategory(tx: Tx, categoryName: string | null): Promise<IntakeField[]> {
  if (!categoryName) return [];
  const cat = await tx.category.findFirst({ where: { name: categoryName }, select: { intakeSchema: true } });
  return parseIntakeSchema(cat?.intakeSchema);
}

/** Validate + normalise the buyer's intake answers against the schema.
 *  Returns only known keys with non-empty values. Throws 422 listing
 *  every missing required field by its buyer-facing label. */
function validateIntake(schema: IntakeField[], raw: unknown): Record<string, string> {
  const input = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const out: Record<string, string> = {};
  const missing: string[] = [];
  for (const field of schema) {
    const v = input[field.key];
    const value = v === null || v === undefined ? "" : String(v).trim();
    if (!value) {
      if (field.required) missing.push(field.label);
      continue;
    }
    if (field.type === "number" && Number.isNaN(Number(value))) {
      throw new ServiceError(`"${field.label}" must be a number`, 422);
    }
    if (field.type === "select" && field.options && field.options.length > 0 && !field.options.includes(value)) {
      throw new ServiceError(`"${field.label}" must be one of: ${field.options.join(", ")}`, 422);
    }
    out[field.key] = value;
  }
  if (missing.length > 0) {
    throw new ServiceError(`Please provide the required service details: ${missing.join(", ")}`, 422);
  }
  return out;
}

async function releaseCoupon(tx: Tx, order: { couponCode: string | null }) {
  if (!order.couponCode) return;
  await tx.coupon.updateMany({
    where: { code: order.couponCode, usedCount: { gt: 0 } },
    data: { usedCount: { decrement: 1 } },
  });
}

export class ServiceError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

function dec(n: number | string | Prisma.Decimal): Prisma.Decimal {
  return new Prisma.Decimal(n as never);
}

async function notify(tx: Tx, userId: string | null, title: string, message: string, type: string) {
  if (!userId) return;
  await tx.notification.create({ data: { userId, title, message, type } });
}

async function notifyAdmins(tx: Tx, title: string, message: string, type: string) {
  const admins = await tx.profile.findMany({ where: { role: { in: ["admin", "moderator"] } }, select: { id: true } });
  for (const a of admins) await notify(tx, a.id, title, message, type);
}

async function getWalletForUpdate(tx: Tx, userId: string) {
  let wallet = await tx.wallet.findUnique({ where: { userId } });
  if (!wallet) wallet = await tx.wallet.create({ data: { userId, balance: 0 } });
  return wallet;
}

async function creditWallet(tx: Tx, userId: string, amount: Prisma.Decimal, type: string, opts: { method?: string; trxId?: string; note?: string; referenceId?: string } = {}) {
  const wallet = await getWalletForUpdate(tx, userId);
  await tx.wallet.update({ where: { id: wallet.id }, data: { balance: { increment: amount } } });
  await tx.walletTransaction.create({
    data: {
      walletId: wallet.id,
      amount,
      type,
      status: "completed",
      method: opts.method,
      trxId: opts.trxId,
      note: opts.note,
      referenceId: opts.referenceId ?? null,
    },
  });
}

async function debitWallet(tx: Tx, userId: string, amount: Prisma.Decimal, type: string, opts: { note?: string; referenceId?: string } = {}) {
  const wallet = await getWalletForUpdate(tx, userId);
  if (amount.gt(0)) {
    // Compare-and-set (problem hunt L6, 2026-12-09): the balance
    // condition rides on the UPDATE itself — the same pattern the
    // admin wallet-adjust endpoint adopted in WS1 — so two concurrent
    // debits can no longer both pass a stale pre-check and drive the
    // wallet negative. A count of 0 means the balance moved under us
    // (or was insufficient to begin with).
    const res = await tx.wallet.updateMany({
      where: { id: wallet.id, balance: { gte: amount } },
      data: { balance: { decrement: amount } },
    });
    if (res.count !== 1) throw new ServiceError("Insufficient wallet balance", 402);
  } else if (dec(wallet.balance).lt(amount)) {
    throw new ServiceError("Insufficient wallet balance", 402);
  }
  await tx.walletTransaction.create({
    data: {
      walletId: wallet.id,
      amount: amount.negated(),
      type,
      status: "completed",
      method: "wallet",
      note: opts.note,
      referenceId: opts.referenceId ?? null,
    },
  });
}

/** Z2U parity: the buyer's confirm window runs from DELIVERY, not from
 *  payment. When an order is first delivered, the escrow hold extends
 *  to deliveredAt + ESCROW_HOLD_MS (72h) whenever that is later than
 *  the payment-anchored hold — a slow delivery never eats into the
 *  buyer's 3 days. Returns the update fragment (empty when the current
 *  hold already covers the delivery-anchored window, or escrow is no
 *  longer open). */
function deliveryHoldExtension(
  order: { escrowState: string; escrowHoldUntil: Date | null },
  deliveredAt: Date,
): { escrowHoldUntil?: Date } {
  if (order.escrowState !== "in_escrow") return {};
  const until = escrowHoldUntilFor(deliveredAt);
  if (order.escrowHoldUntil && order.escrowHoldUntil.getTime() >= until.getTime()) return {};
  return { escrowHoldUntil: until };
}

/** Assign up to `maxUnits` available inventory units to the order and
 *  attach their credentials. The first unit ever delivered fills the
 *  order's credential fields; later units append "Account N:" lines to
 *  the credential notes (the original auto-delivery format). Sets
 *  deliveredQuantity per batch; the FIRST delivery flips the order to
 *  "Delivering" and starts deliveredAt — so a partially delivered order
 *  enters the same 72h-confirm window as a full one, and the buyer can
 *  confirm the delivered part / cancel the remainder. sold increments
 *  per batch (delivered part stays sold even if the rest is cancelled).
 *  SERVICE products never touch inventory. Returns units assigned in
 *  THIS call. */
async function assignInventoryUnits(
  tx: Tx,
  order: { id: string; productId: string | null; quantity: number; deliveredQuantity: number; credentialUsername: string | null },
  maxUnits: number,
) {
  if (!order.productId) return 0;
  const product = await tx.product.findUnique({
    where: { id: order.productId },
    select: { fulfilmentType: true },
  });
  if (!product || product.fulfilmentType === "service") return 0;

  const remaining = order.quantity - order.deliveredQuantity;
  const want = Math.min(maxUnits, remaining);
  if (want <= 0) return 0;

  const availableBefore = await tx.inventory.count({ where: { productId: order.productId, status: "available" } });
  const candidates = await tx.inventory.findMany({
    where: { productId: order.productId, status: "available" },
    orderBy: { createdAt: "asc" },
    take: want,
  });
  if (candidates.length === 0) return 0;

  // WS15-F9: claim each unit CONDITIONALLY (status must still be
  // "available" at write time). A unit another transaction claimed
  // first yields count 0 and is never attached to this order — the
  // same credential set can no longer be delivered to two orders.
  const items: typeof candidates = [];
  for (const item of candidates) {
    const claim = await tx.inventory.updateMany({
      where: { id: item.id, status: "available" },
      data: { status: "assigned", orderId: order.id, assignedAt: new Date() },
    });
    if (claim.count === 1) items.push(item);
  }
  if (items.length < candidates.length) {
    // Units that existed at selection time were taken by a concurrent
    // order. Abort so this transaction rolls back entirely (payment,
    // coupon, counters) instead of delivering a short/duplicate set.
    throw new ServiceError("Stock changed while your order was being prepared — please try again", 409);
  }

  const hasCredentials = !!order.credentialUsername;
  const first = hasCredentials ? null : items[0];
  const restItems = hasCredentials ? items : items.slice(1);
  const notesParts: string[] = [];
  if (first) {
    if (first.additionalInfo) notesParts.push(first.additionalInfo);
    if (first.twoFactorSecret) notesParts.push(`2FA secret: ${first.twoFactorSecret}`);
    if (first.recoveryEmail) notesParts.push(`Recovery email: ${first.recoveryEmail}`);
  }
  restItems.forEach((item, i) => {
    const n = order.deliveredQuantity + (hasCredentials ? 0 : 1) + i + 1;
    notesParts.push(
      `Account ${n}: ${item.accountLogin} / ${item.accountPassword}` +
        (item.twoFactorSecret ? ` (2FA: ${item.twoFactorSecret})` : "") +
        (item.recoveryEmail ? ` (recovery: ${item.recoveryEmail})` : "") +
        (item.additionalInfo ? ` — ${item.additionalInfo}` : ""),
    );
  });

  const current = await tx.order.findUnique({
    where: { id: order.id },
    select: { credentialNotes: true, escrowState: true, escrowHoldUntil: true },
  });
  const allNotes = [current?.credentialNotes, ...notesParts].filter(Boolean).join("\n");
  const newDelivered = order.deliveredQuantity + items.length;
  const fullyDelivered = newDelivered >= order.quantity;
  const firstDeliveryAt = order.deliveredQuantity === 0 ? new Date() : null;

  await tx.order.update({
    where: { id: order.id },
    data: {
      ...(first
        ? {
            credentialUsername: first.accountLogin,
            credentialPassword: first.accountPassword,
            // Dedicated 2FA vault fields (the notes text above stays as a fallback record).
            twoFactorSecret: first.twoFactorSecret || null,
            recoveryEmail: first.recoveryEmail || null,
          }
        : {}),
      credentialNotes: allNotes || null,
      deliveredQuantity: newDelivered,
      ...(firstDeliveryAt
        ? {
            status: "Delivering",
            deliveredAt: firstDeliveryAt,
            // First delivery starts the buyer's 72h confirm window.
            ...(current ? deliveryHoldExtension(current, firstDeliveryAt) : {}),
          }
        : {}),
    },
  });
  await tx.product.update({ where: { id: order.productId }, data: { sold: { increment: items.length } } });
  await logOrderEvent(
    tx,
    order.id,
    "system",
    "delivered",
    fullyDelivered
      ? `Delivered all ${order.quantity} unit(s) from inventory`
      : `Partial delivery: ${newDelivered} of ${order.quantity} unit(s) delivered from inventory`,
  );
  await syncDerivedStock(tx, order.productId);
  await maybeQueueLowStock(tx, order.productId, availableBefore, availableBefore - items.length);
  return items.length;
}

/** Back-compat wrapper: assign as many units as the order still needs. */
async function autoDeliver(
  tx: Tx,
  order: { id: string; productId: string | null; quantity: number; deliveredQuantity: number; credentialUsername: string | null },
) {
  return assignInventoryUnits(tx, order, order.quantity);
}

/** Shared "payment is now verified" transition + auto-delivery attempt. */
async function markPaidAndDeliver(tx: Tx, orderId: string, paymentMethod: string) {
  const order = await tx.order.findUnique({ where: { id: orderId } });
  if (!order) throw new ServiceError("Order not found", 404);
  if (order.paymentStatus === "paid") return order; // idempotent
  const updated = await tx.order.update({
    where: { id: orderId },
    data: {
      paymentStatus: "paid",
      paymentMethod,
      paidAt: new Date(),
      escrowState: "in_escrow",
      escrowHoldUntil: new Date(Date.now() + ESCROW_HOLD_MS),
      status: order.status === "New Order" ? "PREPARING" : order.status,
    },
  });
  await logOrderEvent(tx, orderId, paymentMethod === "stripe" ? "stripe" : "system", "payment_verified", paymentMethod === "free" ? "Free order — no payment required" : `Paid via ${paymentMethod}`);
  await autoDeliver(tx, updated);
  const after = await tx.order.findUnique({ where: { id: orderId } });
  const deliveredQty = after?.deliveredQuantity ?? 0;
  const fullyDelivered = deliveredQty >= order.quantity;
  const partiallyDelivered = !fullyDelivered && deliveredQty > 0;
  // Free orders never made a payment, so the "payment confirmed" email
  // is skipped for them (owner order 2026-12-02); delivery mails below
  // and the in-app notification still go out.
  if (paymentMethod !== "free") await queuePaymentConfirmed(tx, updated);
  if (fullyDelivered) {
    await queueDelivered(tx, updated);
  } else if (partiallyDelivered) {
    await queueDelivered(tx, updated, { partial: true, deliveredQuantity: deliveredQty });
  } else {
    await queueProcessingStarted(tx, updated);
  }
  if (order.userId) {
    const isFree = paymentMethod === "free";
    const verifiedLead = isFree ? "Your free order is confirmed" : "Your payment was verified";
    await notify(
      tx,
      order.userId,
      isFree ? "Free order confirmed" : "Payment verified",
      fullyDelivered
        ? `${verifiedLead} and your credentials are ready in the vault.`
        : partiallyDelivered
          ? `${verifiedLead}. ${deliveredQty} of ${order.quantity} unit(s) are ready in the vault; the rest will follow.`
          : `${verifiedLead}. Your order is being prepared for delivery.`,
      "payment",
    );
  }
  return after;
}

// ─── Orders ────────────────────────────────────────────────────────────────

export async function createOrder(input: {
  userId: string;
  username: string;
  email: string;
  productId: string;
  quantity: number;
  customerEmail?: string;
  variantLabel?: string;
  couponCode?: string;
  /** SERVICE products only: the buyer's checkout intake answers. */
  intakeData?: unknown;
  /** WS15-F1: client-supplied idempotency key (UUID, orders.idempotency_key
   *  is unique). A replay with the same key returns the existing order
   *  instead of creating a duplicate. */
  idempotencyKey?: string;
  /** WS15-F2: pay from the wallet INSIDE this transaction. Creation and
   *  payment commit or roll back together — a failed wallet payment can
   *  no longer leave a committed unpaid order holding stock + a coupon. */
  payWithWallet?: boolean;
}) {
  const qty = Math.max(1, Math.floor(input.quantity || 1));
  return withTx(async (tx) => {
    // Idempotent replay: the key already produced an order — return it
    // untouched (no new stock reservation, coupon use or debit). A key
    // belonging to a different buyer is a conflict, never a leak.
    if (input.idempotencyKey) {
      const existing = await tx.order.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
      if (existing) {
        if (existing.userId !== input.userId) throw new ServiceError("This checkout key was already used by another account", 409);
        return existing;
      }
    }
    // Hide Shop (P0): a closed store takes no new orders. Existing orders
    // keep flowing (payment, delivery, disputes) — only creation stops.
    const open = await tx.storeSetting.findUnique({ where: { key: "store_open" } });
    if (open?.value === "false") throw new ServiceError("The store is temporarily closed and is not accepting new orders right now.", 503);

    // Fix Round 7 (customer suspend): a suspended buyer cannot order.
    // The flag is user_risk_profiles.is_blocked, toggled from Admin →
    // Customers. Reads of their history stay open; creation stops.
    const risk = await tx.userRiskProfile.findUnique({ where: { userId: input.userId }, select: { isBlocked: true } });
    if (risk?.isBlocked) throw new ServiceError("This account is suspended and cannot place orders. Please contact support.", 403);

    const product = await tx.product.findUnique({ where: { id: input.productId } });
    if (!product) throw new ServiceError("Product not found", 404);
    if (!product.isActive) throw new ServiceError("This product is no longer available", 409);
    // Fix Round 6 (video-gap #3): an expired listing cannot be ordered
    // even by a direct API call — the storefront hides it, and this is
    // the server-side half of the same rule.
    if (product.listingExpiresAt && product.listingExpiresAt.getTime() <= Date.now()) {
      throw new ServiceError("This listing has expired and is no longer on sale", 409);
    }
    if (qty < product.minQuantity) {
      throw new ServiceError(`Minimum order quantity for this product is ${product.minQuantity}`, 422);
    }

    // SERVICE products: the category's intake form is REQUIRED and is
    // collected BEFORE payment (the order is created here, payment
    // follows) — missing required answers reject the order with 422.
    // Stored verbatim (normalised to known keys) on orders.intake_data.
    const isService = product.fulfilmentType === "service";
    let intake: Record<string, string> | null = null;
    if (isService) {
      const schema = await intakeSchemaForCategory(tx, product.category);
      intake = validateIntake(schema, input.intakeData);
    }

    // Variant ("Custom Program") selection: adjusts the unit price and
    // may carry its own stock pool for manually-stocked products.
    let variant: ProductVariant | null = null;
    if (input.variantLabel) {
      variant = parseVariants(product.variants).find((v) => v.label === input.variantLabel) || null;
      if (!variant) throw new ServiceError("That variant is no longer available", 422);
    }
    const unitPrice = dec(product.price).add(variant ? variant.priceDelta : 0);
    if (unitPrice.lt(0)) throw new ServiceError("Invalid variant price", 422);

    // Stock. Two models, one visible number:
    //  - manual products: products.stock is the counter, decremented here
    //    (reservation) and restored on cancel.
    //  - inventory-derived products: sellable = available inventory −
    //    units reserved by unpaid orders (syncDerivedStock's formula);
    //    nothing is decremented here, the cache is re-synced instead.
    if (product.useInventoryStock && !isService) {
      const [available, reserved] = await Promise.all([
        tx.inventory.count({ where: { productId: product.id, status: "available" } }),
        tx.order.aggregate({
          where: {
            productId: product.id,
            paymentStatus: { in: ["unpaid", "pending_verification"] },
            status: { notIn: ["Canceled", "Refunded"] },
          },
          _sum: { quantity: true },
        }),
      ]);
      const sellable = available - (reserved._sum.quantity || 0);
      if (sellable <= 0) throw new ServiceError("This product is out of stock", 409);
      if (qty > sellable) throw new ServiceError(`Only ${sellable} unit(s) left in stock`, 409);
    } else {
      if (product.stock <= 0) throw new ServiceError("This product is out of stock", 409);
      if (qty > product.stock) throw new ServiceError(`Only ${product.stock} unit(s) left in stock`, 409);
      if (variant && variant.stock !== null && variant.stock !== undefined && qty > variant.stock) {
        throw new ServiceError(`Only ${variant.stock} unit(s) left for this variant`, 409);
      }
      // WS15-F9: conditional decrement — `stock >= qty` is part of the
      // UPDATE itself, not a check-then-act. A concurrent order that
      // took the stock first makes this match 0 rows and the whole
      // transaction rolls back; stock can never go negative.
      const decremented = await tx.product.updateMany({
        where: { id: product.id, stock: { gte: qty } },
        data: { stock: { decrement: qty } },
      });
      if (decremented.count !== 1) throw new ServiceError("This product just sold out — please try again", 409);
      if (variant && variant.stock !== null && variant.stock !== undefined) {
        // Variant stock lives in a JSON column (no conditional UPDATE
        // possible). It is still race-safe here: the product-row UPDATE
        // above holds that row's lock until this transaction commits,
        // so a concurrent buyer blocks on its own decrement and only
        // re-reads variants after our change is committed. Re-read the
        // fresh row and refuse if the variant pool no longer covers qty.
        const fresh = await tx.product.findUnique({ where: { id: product.id }, select: { variants: true } });
        const freshVariant = parseVariants(fresh?.variants).find((v) => v.label === variant!.label);
        if (!freshVariant || freshVariant.stock === null || freshVariant.stock === undefined || freshVariant.stock < qty) {
          throw new ServiceError(`Only ${Math.max(0, freshVariant?.stock ?? 0)} unit(s) left for this variant`, 409);
        }
        await adjustVariantStock(tx, { id: product.id, variants: fresh?.variants, useInventoryStock: product.useInventoryStock }, variant.label, -qty);
      }
    }

    const subtotal = unitPrice.mul(qty);
    let discount = dec(0);
    let couponCode: string | null = null;
    let pricedCoupon: Awaited<ReturnType<typeof priceCoupon>>["coupon"] | null = null;
    if (input.couponCode && input.couponCode.trim()) {
      const priced = await priceCoupon(tx, input.couponCode, input.userId, product, subtotal);
      discount = priced.discount;
      couponCode = priced.coupon.code;
      pricedCoupon = priced.coupon;
      // The usage increment itself happens AFTER the order row exists
      // (below) so the per-user limit can be re-counted against
      // committed redemptions while the coupon row lock is held.
    }
    // Free orders (owner order 2026-12-02): the service fee is charged
    // only when something is actually payable for the merchandise. A $0
    // product — or a coupon covering the full subtotal — must total
    // exactly $0.00; a fee on a free order would make it not free.
    // Normal orders keep the configured fee; historical orders are
    // never rewritten.
    const merchandiseTotal = subtotal.sub(discount);
    const serviceFee = merchandiseTotal.gt(0) ? dec(await getServiceFeeUsd()) : dec(0);
    const total = merchandiseTotal.add(serviceFee);
    const order = await tx.order.create({
      data: {
        productId: product.id,
        userId: input.userId,
        username: input.username,
        customerEmail: input.customerEmail || input.email,
        quantity: qty,
        totalPrice: total,
        serviceFee,
        variantLabel: variant?.label || null,
        intakeData: intake ?? undefined,
        couponCode,
        discountAmount: discount,
        status: "New Order",
        paymentStatus: "unpaid",
        escrowState: "pending_payment",
        idempotencyKey: input.idempotencyKey || null,
      },
    });
    if (pricedCoupon) {
      // WS15-F8: conditional increment — `usedCount < maxUses` is part
      // of the UPDATE, so two concurrent checkouts cannot both pass a
      // stale check. count 0 means the limit was reached in between.
      const incremented = await tx.coupon.updateMany({
        where: {
          id: pricedCoupon.id,
          ...(pricedCoupon.maxUses !== null ? { usedCount: { lt: pricedCoupon.maxUses } } : {}),
        },
        data: { usedCount: { increment: 1 } },
      });
      if (incremented.count !== 1) throw new ServiceError("This coupon has reached its usage limit", 422);
      // Per-user limit, re-counted INSIDE the transaction while this
      // increment holds the coupon row lock: a concurrent checkout by
      // the same buyer blocks on its own increment until we commit, so
      // its count sees this order. The count includes the order just
      // created above, hence `>` (not `>=`) against the limit.
      const userUses = await tx.order.count({
        where: { userId: input.userId, couponCode: pricedCoupon.code, status: { notIn: ["Canceled"] } },
      });
      if (userUses > pricedCoupon.perUserLimit) throw new ServiceError("You have already used this coupon", 422);
    }
    if (product.useInventoryStock && !isService) await syncDerivedStock(tx, product.id);
    await logOrderEvent(tx, order.id, "buyer", "created", `Order placed × ${qty}${variant ? ` · ${variant.label}` : ""}${couponCode ? ` · coupon ${couponCode}` : ""}${isService ? " · service intake received" : ""}${total.eq(0) ? " · free order" : ""}`);
    if (total.eq(0)) {
      // Free order (owner order 2026-12-02): nothing is payable, so the
      // order settles immediately through the SAME paid pipeline as a
      // wallet/Stripe order (escrow hold, auto-delivery, completion) —
      // with no wallet transaction and no payment attempt. The two
      // payment-worded emails are skipped on purpose: order-received
      // says "awaiting payment" and payment-confirmed announces a
      // payment that never happened. Delivery/processing mails and the
      // in-app notifications still go out via markPaidAndDeliver.
      const paidOrder = await markPaidAndDeliver(tx, order.id, "free");
      await notifyAdmins(tx, "New free order", `${input.username} placed a free order: ${product.title} × ${qty} ($0.00) — no payment required.`, "order");
      return paidOrder ?? order;
    }
    if (input.payWithWallet) {
      // WS15-F2 / WS3-F3: wallet payment INSIDE the creation transaction.
      // debitWallet throws 402 on insufficient balance and the whole
      // transaction rolls back — no orphan unpaid order, no stock held,
      // no coupon redemption consumed.
      await debitWallet(tx, input.userId, total, "purchase", { note: `Payment for order ${orderCode(order.id)}`, referenceId: order.id });
      const paidOrder = await markPaidAndDeliver(tx, order.id, "wallet");
      await queueOrderReceived(tx, order);
      await queueAdminNewOrder(tx, order);
      await notifyAdmins(tx, "New order", `${input.username} ordered ${product.title} × ${qty} ($${total.toFixed(2)}) — paid by wallet.`, "order");
      return paidOrder ?? order;
    }
    await queueOrderReceived(tx, order);
    await queueAdminNewOrder(tx, order);
    await notify(tx, input.userId, "Order placed", `Your order ${orderCode(order.id)} for ${product.title} × ${qty} was placed — complete payment to start delivery.`, "order");
    await notifyAdmins(tx, "New order", `${input.username} ordered ${product.title} × ${qty} ($${total.toFixed(2)}) — awaiting payment.`, "order");
    return order;
  });
}

async function releaseAssignedInventory(tx: Tx, orderId: string, toStatus: "available" | "used" | "flagged") {
  await tx.inventory.updateMany({
    where: { orderId },
    data: { status: toStatus, ...(toStatus === "available" ? { orderId: null, assignedAt: null } : {}) },
  });
}

export async function payOrderWithWallet(orderId: string, userId: string) {
  return withTx(async (tx) => {
    const order = await tx.order.findUnique({ where: { id: orderId } });
    if (!order) throw new ServiceError("Order not found", 404);
    if (order.userId !== userId) throw new ServiceError("Not your order", 403);
    if (order.paymentStatus === "paid") throw new ServiceError("Order is already paid", 409);
    if (order.status === "Canceled" || order.status === "Refunded") throw new ServiceError("Order is closed", 409);
    await debitWallet(tx, userId, dec(order.totalPrice), "purchase", { note: `Payment for order ${orderCode(order.id)}`, referenceId: order.id });
    return markPaidAndDeliver(tx, orderId, "wallet");
  });
}

// NOTE (R2, owner ruling 2026-11-01): this is an INTERNATIONAL store —
// card (Stripe) + store wallet only. The old manual mobile-money
// submission path (submitManualPayment: buyers sending money to a store
// number and submitting a transaction ID for order payments and wallet
// top-ups) was removed entirely; the API entry points now refuse it.
// reviewPaymentRequest below remains ONLY so an admin can still resolve
// a historical pending request if one exists.

export async function reviewPaymentRequest(prId: string, approve: boolean, adminNote?: string) {
  return withTx(async (tx) => {
    const pr = await tx.paymentRequest.findUnique({ where: { id: prId } });
    if (!pr) throw new ServiceError("Payment request not found", 404);
    if (pr.status !== "pending") throw new ServiceError("This payment was already reviewed", 409);

    // Compare-and-set (WS1 finding): the status flip is conditional on
    // the row still being pending, so two concurrent reviews cannot
    // both act — the loser gets a 409 and no money moves twice. Same
    // pattern as reviewTopupClaim in manual-payments.ts.
    const cas = await tx.paymentRequest.updateMany({
      where: { id: prId, status: "pending" },
      data: { status: approve ? "approved" : "rejected", adminNote: adminNote || null, reviewedAt: new Date() },
    });
    if (cas.count !== 1) throw new ServiceError("This payment was already reviewed", 409);
    const updated = await tx.paymentRequest.findUniqueOrThrow({ where: { id: prId } });

    if (pr.purpose === "order" && pr.orderId) {
      if (approve) {
        await markPaidAndDeliver(tx, pr.orderId, pr.method);
      } else {
        const order = await tx.order.findUnique({ where: { id: pr.orderId } });
        if (order && order.paymentStatus === "pending_verification") {
          await tx.order.update({ where: { id: order.id }, data: { paymentStatus: "unpaid" } });
          await logOrderEvent(tx, order.id, "admin", "payment_rejected", adminNote || "Payment could not be verified");
          await syncDerivedStock(tx, order.productId);
          if (order.userId) await notify(tx, order.userId, "Payment not verified", "We could not verify your payment. Please contact support for help completing your order.", "payment");
        }
      }
    } else if (pr.purpose === "topup" && pr.userId) {
      if (approve) {
        await creditWallet(tx, pr.userId, dec(pr.amount), "topup", { method: pr.method, trxId: pr.trxId, note: "Top-up — verified by the store" });
        await notify(tx, pr.userId, "Wallet topped up", `$${dec(pr.amount).toFixed(2)} was added to your wallet.`, "payment");
      } else {
        await notify(tx, pr.userId, "Top-up not verified", "We could not verify your top-up payment. Please contact support.", "payment");
      }
    }
    return updated;
  });
}

/** Refund a paid order to the buyer's wallet (shared by cancel/dispute/admin refund). */
async function refundOrderToWallet(
  tx: Tx,
  order: NonNullable<Awaited<ReturnType<typeof prisma.order.findUnique>>>,
  reason: string,
  // "cancel" → cancelled-&-refunded mail; "refund" → refund mail;
  // "none" → the dispute-outcome mail already covers the refund.
  emailMode: "cancel" | "refund" | "none" = "refund",
) {
  const wasDelivered =
    order.status === "Delivering" || order.status === "Completed" || order.deliveredQuantity > 0 || !!order.deliveredAt;
  // Free orders (total $0.00, owner order 2026-12-02) never took money,
  // so a refund moves nothing: skip the wallet credit entirely rather
  // than writing a $0 ledger row — a free order leaves no wallet trace.
  if (order.userId && dec(order.totalPrice).gt(0)) {
    await creditWallet(tx, order.userId, dec(order.totalPrice), "refund", { note: reason, referenceId: order.id });
  }
  // Credentials already exposed → stock units are consumed, never resold.
  await releaseAssignedInventory(tx, order.id, wasDelivered ? "used" : "available");
  if (order.productId) {
    const product = await tx.product.findUnique({ where: { id: order.productId } });
    if (product && (!product.useInventoryStock || product.fulfilmentType === "service")) {
      // Manual-counter stock: only the UNDELIVERED remainder was never
      // sold — that part of the reservation goes back (0 when the order
      // was fully delivered, the full quantity when nothing was).
      const restore = order.quantity - order.deliveredQuantity;
      if (restore > 0) {
        await tx.product.update({ where: { id: order.productId }, data: { stock: { increment: restore } } });
        await adjustVariantStock(tx, product, order.variantLabel, restore);
      }
    }
  }
  await releaseCoupon(tx, order);
  const updated = await tx.order.update({
    where: { id: order.id },
    data: { status: "Refunded", paymentStatus: "refunded", escrowState: "refunded" },
  });
  await syncDerivedStock(tx, order.productId);
  await logOrderEvent(tx, order.id, "system", "refunded", reason);
  if (emailMode === "cancel") await queueRefundIssued(tx, updated, { cancelled: true });
  else if (emailMode === "refund") await queueRefundIssued(tx, updated);
  if (order.userId) await notify(tx, order.userId, "Refund issued", `$${dec(order.totalPrice).toFixed(2)} was refunded to your wallet.`, "payment");
  return updated;
}

export async function cancelOrder(orderId: string, actor: { userId: string; isAdmin: boolean }) {
  return withTx(async (tx) => {
    const order = await tx.order.findUnique({ where: { id: orderId } });
    if (!order) throw new ServiceError("Order not found", 404);
    if (!actor.isAdmin && order.userId !== actor.userId) throw new ServiceError("Not your order", 403);
    if (["Canceled", "Refunded", "Completed"].includes(order.status)) throw new ServiceError(`Order is already ${order.status.toLowerCase()}`, 409);

    if (order.paymentStatus === "paid") {
      // Paid orders are refunded to the wallet, never silently cancelled.
      return refundOrderToWallet(tx, order, `Refund for cancelled order ${orderCode(order.id)}`, "cancel");
    }
    // Unpaid / pending: reject any pending payment + restore reserved stock.
    await tx.paymentRequest.updateMany({ where: { orderId: order.id, status: "pending" }, data: { status: "rejected", adminNote: "Order cancelled", reviewedAt: new Date() } });
    if (order.productId) {
      const product = await tx.product.findUnique({ where: { id: order.productId } });
      if (product && (!product.useInventoryStock || product.fulfilmentType === "service")) {
        await tx.product.update({ where: { id: order.productId }, data: { stock: { increment: order.quantity } } });
        await adjustVariantStock(tx, product, order.variantLabel, order.quantity);
      }
    }
    await releaseCoupon(tx, order);
    const updated = await tx.order.update({ where: { id: order.id }, data: { status: "Canceled" } });
    await syncDerivedStock(tx, order.productId);
    await logOrderEvent(tx, order.id, actor.isAdmin ? "admin" : "buyer", "canceled", "Unpaid order canceled; reserved stock restored");
    await queueOrderCancelled(tx, updated);
    if (order.userId) {
      await notify(tx, order.userId, "Order cancelled", `Your order ${orderCode(order.id)} was cancelled before payment. No charge was made.`, "order");
    }
    return updated;
  });
}

export async function deliverManually(orderId: string, creds: { username: string; password: string; notes?: string; twoFactorSecret?: string; recoveryEmail?: string }) {
  return withTx(async (tx) => {
    const order = await tx.order.findUnique({ where: { id: orderId } });
    if (!order) throw new ServiceError("Order not found", 404);
    if (order.paymentStatus !== "paid") throw new ServiceError("Order is not paid yet — verify payment before delivering", 409);
    if (!creds.username.trim() || !creds.password.trim()) throw new ServiceError("Username and password are required", 422);
    // Length caps (WS6): delivery credentials are stored + emailed —
    // unbounded free text has no place in them.
    if (creds.username.length > 200 || creds.password.length > 500) {
      throw new ServiceError("Credential username or password is too long", 422);
    }
    if ((creds.notes?.length ?? 0) > 4000) throw new ServiceError("Delivery notes are too long (max 4,000 characters)", 422);
    if ((creds.twoFactorSecret?.length ?? 0) > 500) throw new ServiceError("Two-factor secret is too long", 422);
    if (creds.recoveryEmail && (creds.recoveryEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(creds.recoveryEmail.trim()))) {
      throw new ServiceError("Recovery email does not look like a valid email address", 422);
    }
    const productType = order.productId
      ? (await tx.product.findUnique({ where: { id: order.productId }, select: { fulfilmentType: true } }))?.fulfilmentType
      : null;
    if (productType === "service") {
      throw new ServiceError("This is a service order — complete it with a completion proof instead of credentials", 409);
    }
    const newlyDelivered = order.quantity - order.deliveredQuantity;
    const deliveredAt = order.deliveredAt ?? new Date();
    const updated = await tx.order.update({
      where: { id: orderId },
      data: {
        credentialUsername: creds.username.trim(),
        credentialPassword: creds.password.trim(),
        credentialNotes: creds.notes?.trim() || null,
        twoFactorSecret: creds.twoFactorSecret?.trim() || null,
        recoveryEmail: creds.recoveryEmail?.trim() || null,
        status: "Delivering",
        deliveredAt,
        // First delivery starts the buyer's 72h confirm window.
        ...deliveryHoldExtension(order, deliveredAt),
        deliveredQuantity: order.quantity,
      },
    });
    if (order.productId) {
      await tx.product.update({ where: { id: order.productId }, data: { sold: { increment: Math.max(0, newlyDelivered) } } });
      // Inventory-derived products: a manual delivery consumes real units
      // so the derived stock can never oversell what was handed over.
      // Only the not-yet-delivered remainder consumes spares (units the
      // auto-delivery already assigned are not double-counted).
      const product = await tx.product.findUnique({ where: { id: order.productId }, select: { useInventoryStock: true } });
      if (product?.useInventoryStock) {
        const availableBefore = await tx.inventory.count({ where: { productId: order.productId, status: "available" } });
        const spare = await tx.inventory.findMany({
          where: { productId: order.productId, status: "available" },
          orderBy: { createdAt: "asc" },
          take: Math.max(0, newlyDelivered),
        });
        // WS15-F9: conditional claim, same pattern as assignInventoryUnits —
        // a unit already claimed by another order is skipped, never shared.
        let consumed = 0;
        for (const item of spare) {
          const claim = await tx.inventory.updateMany({
            where: { id: item.id, status: "available" },
            data: { status: "used", orderId: order.id, assignedAt: new Date() },
          });
          if (claim.count === 1) consumed += 1;
        }
        await syncDerivedStock(tx, order.productId);
        await maybeQueueLowStock(tx, order.productId, availableBefore, availableBefore - consumed);
      }
    }
    await logOrderEvent(tx, orderId, "admin", "delivered", "Credentials delivered by the store");
    await queueDelivered(tx, updated);
    if (order.userId) await notify(tx, order.userId, "Order delivered", "Your credentials are ready in the order vault.", "delivery");
    return updated;
  });
}

// ─── Seller order-desk flow (Z2U parity): Start Trading → Accounts Info
// ─── unit submits → Confirm Delivered ─────────────────────────────────
// The desk flow the admin runs from Order Details. It is NOT a parallel
// state machine: Start Trading is the seller accepting a New Order
// (status → PREPARING, the same status payment verification lands on);
// each Accounts Info Submit delivers ONE unit through the same
// bookkeeping deliverManually uses (credential mirror, sold counter,
// inventory consumption, deliveredQuantity, status → Delivering on the
// first unit, escrow/confirm window untouched); Confirm Delivered is
// the seller's sign-off once every unit is in.

export interface DeliveryUnit {
  login_account: string;
  login_password: string;
  two_factor_code: string;
  cookies: string;
  secondary_password?: string;
  reg_first_name?: string;
  reg_last_name?: string;
  reg_country?: string;
  reg_dob?: string;
  bind_email?: string;
  bind_mailbox_password?: string;
  bind_security_1?: string;
  bind_security_2?: string;
  bind_security_3?: string;
  secret_answer_1?: string;
  secret_answer_2?: string;
  secret_answer_3?: string;
  additional_info?: string;
}

const DELIVERY_UNIT_KEYS: (keyof DeliveryUnit)[] = [
  "login_account", "login_password", "two_factor_code", "cookies",
  "secondary_password", "reg_first_name", "reg_last_name", "reg_country",
  "reg_dob", "bind_email", "bind_mailbox_password", "bind_security_1",
  "bind_security_2", "bind_security_3", "secret_answer_1", "secret_answer_2",
  "secret_answer_3", "additional_info",
];

/** The four fields Z2U marks required on its Accounts Info form. */
const DELIVERY_UNIT_REQUIRED: (keyof DeliveryUnit)[] = [
  "login_account", "login_password", "two_factor_code", "cookies",
];

const DELIVERY_UNIT_LABELS: Record<keyof DeliveryUnit, string> = {
  login_account: "Login Account",
  login_password: "Login Password",
  two_factor_code: "2FA Code",
  cookies: "cookies",
  secondary_password: "Secondary Password (Security Answer)",
  reg_first_name: "Account registration information (First Name)",
  reg_last_name: "Account registration information (Last Name)",
  reg_country: "Account registration information (Country)",
  reg_dob: "Account registration information (date of birth)",
  bind_email: "Bind Email Address",
  bind_mailbox_password: "Bind Mailbox Password",
  bind_security_1: "Bind mailbox security issue 1",
  bind_security_2: "Bind mailbox security issue 2",
  bind_security_3: "Bind mailbox security issue 3",
  secret_answer_1: "Secret Answer 1",
  secret_answer_2: "Secret Answer 2",
  secret_answer_3: "Secret Answer 3",
  additional_info: "Additional information",
};

interface DeliveryData {
  units: DeliveryUnit[];
  confirmed_at: string | null;
}

function parseDeliveryData(raw: unknown): DeliveryData {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { units: [], confirmed_at: null };
  const o = raw as Record<string, unknown>;
  const units = Array.isArray(o.units)
    ? (o.units.filter((u) => !!u && typeof u === "object") as DeliveryUnit[])
    : [];
  return { units, confirmed_at: typeof o.confirmed_at === "string" ? o.confirmed_at : null };
}

function normaliseDeliveryUnit(raw: unknown, position: number): DeliveryUnit {
  const input = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const unit = {} as DeliveryUnit;
  for (const key of DELIVERY_UNIT_KEYS) {
    const v = input[key];
    const value = v === null || v === undefined ? "" : String(v).trim();
    if (value.length > 1000) {
      throw new ServiceError(`Account ${position}: a field is too long (max 1,000 characters)`, 422);
    }
    if (value) unit[key] = value;
  }
  const missing = DELIVERY_UNIT_REQUIRED.filter((k) => !unit[k]);
  if (missing.length > 0) {
    throw new ServiceError(
      `Account ${position}: please fill the required fields — ${missing.map((k) => DELIVERY_UNIT_LABELS[k]).join(", ")}`,
      422,
    );
  }
  return unit;
}

/** Money gate for delivery, unchanged: the order must be paid — or cost
 *  nothing at all (a $0 order has nothing to hold in escrow). */
function orderSettled(order: { paymentStatus: string; totalPrice: Prisma.Decimal }) {
  return order.paymentStatus === "paid" || dec(order.totalPrice).eq(0);
}

/** START TRADING: the seller accepts a New Order and starts work.
 *  Status → PREPARING (the canonical preparing status — the same one
 *  payment verification lands on). Allowed before payment: acceptance
 *  moves no money and unlocks nothing — delivery itself stays behind
 *  the paid-or-$0 gate in submitDeliveryUnits. */
export async function startTrading(orderId: string) {
  return withTx(async (tx) => {
    const order = await tx.order.findUnique({ where: { id: orderId } });
    if (!order) throw new ServiceError("Order not found", 404);
    if (order.status !== "New Order") {
      throw new ServiceError(`Trading can only be started on a new order — this order is ${order.status}`, 409);
    }
    const updated = await tx.order.update({ where: { id: orderId }, data: { status: "PREPARING" } });
    await logOrderEvent(tx, orderId, "admin", "trading_started");
    if (orderSettled(order)) await queueProcessingStarted(tx, updated);
    if (order.userId) {
      await notify(tx, order.userId, "Order preparing", `The store has started preparing your order ${orderCode(order.id)}.`, "order");
    }
    return updated;
  });
}

/** Submit one or more Accounts Info units (the form's Submit and the
 *  bulk CSV upload share this path). Each unit is delivered to the
 *  buyer immediately — ASO's partial-delivery semantics: the first
 *  unit flips the order to Delivering and starts the buyer's 72h
 *  confirm window, exactly like an inventory auto-delivery. */
export async function submitDeliveryUnits(orderId: string, rawUnits: unknown) {
  if (!Array.isArray(rawUnits) || rawUnits.length === 0) {
    throw new ServiceError("No account information was submitted", 422);
  }
  if (rawUnits.length > 100) throw new ServiceError("At most 100 accounts can be submitted at once", 422);
  return withTx(async (tx) => {
    const order = await tx.order.findUnique({ where: { id: orderId } });
    if (!order) throw new ServiceError("Order not found", 404);
    if (!orderSettled(order)) {
      throw new ServiceError("Order is not paid yet — delivery unlocks once the buyer's payment is verified", 409);
    }
    if (!["PREPARING", "Delivering", "Disputed"].includes(order.status)) {
      throw new ServiceError(`Accounts can only be submitted on an order being prepared or delivered — this order is ${order.status}. Start trading first.`, 409);
    }
    const productType = order.productId
      ? (await tx.product.findUnique({ where: { id: order.productId }, select: { fulfilmentType: true } }))?.fulfilmentType
      : null;
    if (productType === "service") {
      throw new ServiceError("This is a service order — complete it with a completion proof instead of account info", 409);
    }
    const remaining = order.quantity - order.deliveredQuantity;
    if (remaining <= 0) throw new ServiceError("This order is already fully delivered", 409);
    if (rawUnits.length > remaining) {
      throw new ServiceError(`This order needs ${remaining} more account(s) — ${rawUnits.length} were submitted`, 422);
    }
    const units = rawUnits.map((u, i) => normaliseDeliveryUnit(u, order.deliveredQuantity + i + 1));

    const data = parseDeliveryData(order.deliveryData);
    data.units.push(...units);

    // Mirror into the credential_* fields the buyer vault already reads:
    // the first unit ever delivered carries the identity fields; every
    // unit also lands in the notes in the established "Account N:"
    // format (extended fields spelled out for the first unit).
    const mirrorIdentity = !order.credentialUsername;
    const notesParts: string[] = [];
    units.forEach((u, i) => {
      const n = order.deliveredQuantity + i + 1;
      if (i === 0 && mirrorIdentity) {
        if (u.cookies) notesParts.push(`Cookies: ${u.cookies}`);
        if (u.secondary_password) notesParts.push(`Secondary password (security answer): ${u.secondary_password}`);
        const reg = [u.reg_first_name, u.reg_last_name].filter(Boolean).join(" ");
        if (reg || u.reg_country || u.reg_dob) {
          notesParts.push(`Registration: ${[reg, u.reg_country, u.reg_dob ? `DOB ${u.reg_dob}` : ""].filter(Boolean).join(" · ")}`);
        }
        if (u.bind_email) notesParts.push(`Bind email: ${u.bind_email}`);
        if (u.bind_mailbox_password) notesParts.push(`Bind mailbox password: ${u.bind_mailbox_password}`);
        for (const nq of [1, 2, 3] as const) {
          const q = u[`bind_security_${nq}`];
          const a = u[`secret_answer_${nq}`];
          if (q || a) notesParts.push(`Mailbox security ${nq}: ${q || "—"} / ${a || "—"}`);
        }
        if (u.additional_info) notesParts.push(u.additional_info);
      } else {
        notesParts.push(
          `Account ${n}: ${u.login_account} / ${u.login_password}` +
            (u.two_factor_code ? ` (2FA: ${u.two_factor_code})` : "") +
            (u.bind_email ? ` (recovery: ${u.bind_email})` : "") +
            (u.additional_info ? ` — ${u.additional_info}` : ""),
        );
      }
    });
    const allNotes = [order.credentialNotes, ...notesParts].filter(Boolean).join("\n");
    const newDelivered = order.deliveredQuantity + units.length;
    const fullyDelivered = newDelivered >= order.quantity;
    const first = mirrorIdentity ? units[0] : null;

    const updated = await tx.order.update({
      where: { id: orderId },
      data: {
        deliveryData: data as unknown as Prisma.InputJsonValue,
        ...(first
          ? {
              credentialUsername: first.login_account,
              credentialPassword: first.login_password,
              twoFactorSecret: first.two_factor_code || null,
              recoveryEmail: first.bind_email || null,
            }
          : {}),
        credentialNotes: allNotes || null,
        deliveredQuantity: newDelivered,
        ...(order.deliveredQuantity === 0
          ? (() => {
              const deliveredAt = new Date();
              // First unit starts the buyer's 72h confirm window.
              return { status: "Delivering", deliveredAt, ...deliveryHoldExtension(order, deliveredAt) };
            })()
          : {}),
      },
    });

    if (order.productId) {
      await tx.product.update({ where: { id: order.productId }, data: { sold: { increment: units.length } } });
      // Inventory-derived products: a manual delivery consumes real
      // units so the derived stock can never oversell what was handed
      // over (same rule as deliverManually).
      const product = await tx.product.findUnique({ where: { id: order.productId }, select: { useInventoryStock: true } });
      if (product?.useInventoryStock) {
        const availableBefore = await tx.inventory.count({ where: { productId: order.productId, status: "available" } });
        const spare = await tx.inventory.findMany({
          where: { productId: order.productId, status: "available" },
          orderBy: { createdAt: "asc" },
          take: units.length,
        });
        for (const item of spare) {
          await tx.inventory.update({ where: { id: item.id }, data: { status: "used", orderId: order.id, assignedAt: new Date() } });
        }
        await syncDerivedStock(tx, order.productId);
        await maybeQueueLowStock(tx, order.productId, availableBefore, availableBefore - spare.length);
      }
    }

    await logOrderEvent(
      tx,
      orderId,
      "admin",
      "delivered",
      fullyDelivered
        ? `Delivered all ${order.quantity} unit(s) — account info submitted by the store`
        : `Partial delivery: ${newDelivered} of ${order.quantity} unit(s) — account info submitted by the store`,
    );
    if (fullyDelivered) await queueDelivered(tx, updated);
    else await queueDelivered(tx, updated, { partial: true, deliveredQuantity: newDelivered });
    if (order.userId) {
      await notify(
        tx,
        order.userId,
        fullyDelivered ? "Order delivered" : "Units delivered",
        fullyDelivered
          ? "Your account information is ready in the order vault."
          : `${newDelivered} of ${order.quantity} unit(s) are now delivered — see your order vault.`,
        "delivery",
      );
    }
    return updated;
  });
}

/** CONFIRM DELIVERED: the seller's sign-off once every unit has been
 *  submitted. Records the confirmation on the order + timeline; the
 *  order itself stays in Delivering until the buyer confirms receipt,
 *  an admin completes it, or the 72h escrow hold lapses — unchanged. */
export async function confirmDelivery(orderId: string) {
  return withTx(async (tx) => {
    const order = await tx.order.findUnique({ where: { id: orderId } });
    if (!order) throw new ServiceError("Order not found", 404);
    if (order.deliveredQuantity < order.quantity) {
      throw new ServiceError(`Only ${order.deliveredQuantity} of ${order.quantity} unit(s) submitted — submit every account before confirming delivery`, 409);
    }
    if (!["PREPARING", "Delivering"].includes(order.status)) {
      throw new ServiceError(`Cannot confirm delivery on a ${order.status.toLowerCase()} order`, 409);
    }
    const data = parseDeliveryData(order.deliveryData);
    if (data.confirmed_at) throw new ServiceError("Delivery was already confirmed", 409);
    data.confirmed_at = new Date().toISOString();
    const updated = await tx.order.update({
      where: { id: orderId },
      data: { deliveryData: data as unknown as Prisma.InputJsonValue },
    });
    await logOrderEvent(tx, orderId, "admin", "delivery_confirmed", `Seller confirmed delivery — all ${order.quantity} unit(s) delivered`);
    return updated;
  });
}

/** RESEND ORDER: re-send the delivered account information to the
 *  buyer through the existing delivered-email + notification path. */
export async function resendDelivery(orderId: string) {
  return withTx(async (tx) => {
    const order = await tx.order.findUnique({ where: { id: orderId } });
    if (!order) throw new ServiceError("Order not found", 404);
    if (order.deliveredQuantity <= 0) throw new ServiceError("Nothing has been delivered on this order yet", 409);
    if (["Canceled", "Refunded"].includes(order.status)) throw new ServiceError(`Cannot resend a ${order.status.toLowerCase()} order`, 409);
    const full = order.deliveredQuantity >= order.quantity;
    if (full) await queueDelivered(tx, order);
    else await queueDelivered(tx, order, { partial: true, deliveredQuantity: order.deliveredQuantity });
    await logOrderEvent(tx, orderId, "admin", "delivery_resent", "Delivery re-sent to the buyer");
    if (order.userId) {
      await notify(tx, order.userId, "Delivery resent", "Your delivered account information was re-sent — see your order vault.", "delivery");
    }
    return order;
  });
}

// ─── Fulfilment types: progress, proofs, service + partial delivery ────
// Every transition below writes an order_events row in the same
// transaction (the buyer order page renders its timeline from them).

/** Admin posts a work-in-progress note on a paid order. The note lands
 *  in the order timeline (event "progress") and as a buyer notification —
 *  this is how SERVICE orders report their state (Z2U-style). */
export async function addOrderProgress(orderId: string, note: string) {
  const text = (note || "").trim();
  if (!text) throw new ServiceError("A progress note is required", 422);
  if (text.length > 2000) throw new ServiceError("Progress note is too long (max 2,000 characters)", 422);
  return withTx(async (tx) => {
    const order = await tx.order.findUnique({ where: { id: orderId } });
    if (!order) throw new ServiceError("Order not found", 404);
    if (order.paymentStatus !== "paid") throw new ServiceError("Order is not paid yet", 409);
    if (["Completed", "Canceled", "Refunded", "Disputed"].includes(order.status)) {
      throw new ServiceError(`Cannot post progress on a ${order.status.toLowerCase()} order`, 409);
    }
    await logOrderEvent(tx, orderId, "admin", "progress", text);
    if (order.userId) await notify(tx, order.userId, "Order update", text, "order");
    return tx.order.findUnique({ where: { id: orderId } });
  });
}

/** Attach a delivery proof (uploaded file URL and/or a written note) to
 *  an order. kind "completion" proofs are what unlock service delivery. */
export async function addDeliveryProof(
  orderId: string,
  input: { fileUrl?: string; note?: string; kind?: string; createdBy?: string },
) {
  const fileUrl = (input.fileUrl || "").trim() || null;
  const note = (input.note || "").trim() || null;
  if (!fileUrl && !note) throw new ServiceError("Attach a proof file or write a proof note", 422);
  if (note && note.length > 2000) throw new ServiceError("Proof note is too long (max 2,000 characters)", 422);
  if (fileUrl && (fileUrl.length > 500 || !/^(\/api\/uploads\/|https?:\/\/)/.test(fileUrl))) {
    throw new ServiceError("Proof file must be an uploaded file or an http(s) URL", 422);
  }
  const kind = input.kind === "progress" ? "progress" : "completion";
  return withTx(async (tx) => {
    const order = await tx.order.findUnique({ where: { id: orderId } });
    if (!order) throw new ServiceError("Order not found", 404);
    if (["Canceled", "Refunded", "Completed"].includes(order.status)) {
      throw new ServiceError(`Cannot add proof to a ${order.status.toLowerCase()} order`, 409);
    }
    const proof = await tx.deliveryProof.create({
      data: { orderId, fileUrl, note, kind, createdBy: input.createdBy || null },
    });
    await logOrderEvent(
      tx,
      orderId,
      "admin",
      "proof_added",
      `${kind === "completion" ? "Completion" : "Progress"} proof attached${note ? `: ${note}` : ""}`,
    );
    return proof;
  });
}

/** Complete a SERVICE order. Requires at least one completion proof on
 *  file (a file or a written completion note — either may be supplied
 *  with this call as `note`). On success the order enters "Delivering"
 *  exactly like credential delivery: buyer confirms, or the existing
 *  72h escrow rule completes it. */
export async function deliverServiceOrder(orderId: string, input: { note?: string; createdBy?: string } = {}) {
  return withTx(async (tx) => {
    const order = await tx.order.findUnique({ where: { id: orderId } });
    if (!order) throw new ServiceError("Order not found", 404);
    if (order.paymentStatus !== "paid") throw new ServiceError("Order is not paid yet — verify payment before delivering", 409);
    const product = order.productId
      ? await tx.product.findUnique({ where: { id: order.productId }, select: { fulfilmentType: true } })
      : null;
    if (product?.fulfilmentType !== "service") {
      throw new ServiceError("This order is not for a service product", 409);
    }
    if (order.status === "Delivering" && order.deliveredQuantity >= order.quantity) {
      throw new ServiceError("This service order is already delivered", 409);
    }
    if (!["PREPARING", "Delivering", "New Order"].includes(order.status)) {
      throw new ServiceError(`Cannot deliver an order in status ${order.status}`, 409);
    }
    const note = (input.note || "").trim();
    const existingProofs = await tx.deliveryProof.count({ where: { orderId, kind: "completion" } });
    if (existingProofs === 0 && !note) {
      throw new ServiceError("A completion proof is required before a service can be marked delivered — attach a proof file or a written completion note", 422);
    }
    if (note) {
      await tx.deliveryProof.create({
        data: { orderId, note, kind: "completion", createdBy: input.createdBy || null },
      });
    }
    const serviceDeliveredAt = order.deliveredAt ?? new Date();
    const updated = await tx.order.update({
      where: { id: orderId },
      data: {
        status: "Delivering",
        deliveredAt: serviceDeliveredAt,
        // Completion starts the buyer's 72h confirm window.
        ...deliveryHoldExtension(order, serviceDeliveredAt),
        deliveredQuantity: order.quantity,
      },
    });
    await tx.product.update({ where: { id: order.productId as string }, data: { sold: { increment: order.quantity - order.deliveredQuantity } } });
    await logOrderEvent(tx, orderId, "admin", "delivered", "Service completed — completion proof on file, awaiting buyer confirmation");
    await queueDelivered(tx, updated);
    if (order.userId) await notify(tx, order.userId, "Service delivered", "Your service is complete. Please review the proof on your order page and confirm receipt.", "delivery");
    return updated;
  });
}

/** Admin delivers MORE inventory units to a partially delivered order
 *  (e.g. stock arrived after the first batch). */
export async function deliverMoreUnits(orderId: string, units: number) {
  return withTx(async (tx) => {
    const order = await tx.order.findUnique({ where: { id: orderId } });
    if (!order) throw new ServiceError("Order not found", 404);
    if (order.paymentStatus !== "paid") throw new ServiceError("Order is not paid yet", 409);
    if (!["PREPARING", "Delivering"].includes(order.status)) {
      throw new ServiceError(`Cannot deliver more units to a ${order.status.toLowerCase()} order`, 409);
    }
    if (order.deliveredQuantity >= order.quantity) throw new ServiceError("This order is already fully delivered", 409);
    const want = Math.max(1, Math.floor(units || 1));
    const assigned = await assignInventoryUnits(tx, order, want);
    if (assigned === 0) throw new ServiceError("No inventory available for this product right now", 409);
    const fresh = await tx.order.findUnique({ where: { id: orderId } });
    const full = (fresh?.deliveredQuantity ?? 0) >= order.quantity;
    if (full && fresh) await queueDelivered(tx, fresh);
    else if (fresh) await queueDelivered(tx, fresh, { partial: true, deliveredQuantity: fresh.deliveredQuantity });
    if (order.userId) {
      await notify(
        tx,
        order.userId,
        "More units delivered",
        full
          ? "All units of your order are now delivered — see your order vault."
          : `${fresh?.deliveredQuantity} of ${order.quantity} unit(s) are now delivered.`,
        "delivery",
      );
    }
    return fresh;
  });
}

/** Buyer confirms the DELIVERED PART of a partially delivered order.
 *  The order stays open (escrow still held) until the remainder is
 *  delivered or cancelled — confirmation is recorded as an event so it
 *  can happen exactly once. */
export async function confirmPartialReceipt(orderId: string, userId: string) {
  return withTx(async (tx) => {
    const order = await tx.order.findUnique({ where: { id: orderId } });
    if (!order) throw new ServiceError("Order not found", 404);
    if (order.userId !== userId) throw new ServiceError("Not your order", 403);
    if (order.paymentStatus !== "paid") throw new ServiceError("Order is not paid yet", 409);
    if (order.deliveredQuantity <= 0) throw new ServiceError("Nothing has been delivered on this order yet", 409);
    if (order.deliveredQuantity >= order.quantity) {
      throw new ServiceError("This order is fully delivered — use Confirm Receipt to complete it", 409);
    }
    if (!["PREPARING", "Delivering"].includes(order.status)) {
      throw new ServiceError(`Cannot confirm a partial delivery on a ${order.status.toLowerCase()} order`, 409);
    }
    const already = await tx.orderEvent.findFirst({ where: { orderId, event: "partial_confirmed" } });
    if (already) throw new ServiceError("You already confirmed the delivered part of this order", 409);
    await logOrderEvent(tx, orderId, "buyer", "partial_confirmed", `Buyer confirmed receipt of ${order.deliveredQuantity} of ${order.quantity} unit(s)`);
    await notifyAdmins(tx, "Partial delivery confirmed", `Buyer confirmed ${order.deliveredQuantity} of ${order.quantity} unit(s) on order ${orderCode(order.id)}.`, "order");
    return tx.order.findUnique({ where: { id: orderId } });
  });
}

/** Cancel the UNDELIVERED remainder of a partially delivered order and
 *  refund it pro-rata to the buyer's wallet. The delivered part stays
 *  sold; the order completes (escrow released on the delivered part).
 *  Refund = (total − the order's recorded service fee) × remaining ÷
 *  quantity — the fee was earned by processing the order; coupons are
 *  NOT released (the delivered part consumed the redemption). */
export async function cancelRemainder(orderId: string, actor: { userId: string; isAdmin: boolean }) {
  return withTx(async (tx) => {
    const order = await tx.order.findUnique({ where: { id: orderId } });
    if (!order) throw new ServiceError("Order not found", 404);
    if (!actor.isAdmin && order.userId !== actor.userId) throw new ServiceError("Not your order", 403);
    if (order.paymentStatus !== "paid") throw new ServiceError("Order is not paid yet — cancel the order instead", 409);
    if (!["PREPARING", "Delivering"].includes(order.status)) {
      throw new ServiceError(`Cannot cancel a remainder on a ${order.status.toLowerCase()} order`, 409);
    }
    if (order.deliveredQuantity <= 0) throw new ServiceError("Nothing has been delivered yet — cancel or refund the whole order instead", 409);
    if (order.deliveredQuantity >= order.quantity) throw new ServiceError("This order is fully delivered — nothing left to cancel", 409);

    const remaining = order.quantity - order.deliveredQuantity;
    const refund = dec(order.totalPrice).sub(dec(order.serviceFee ?? SERVICE_FEE)).mul(remaining).div(order.quantity).toDecimalPlaces(2);
    if (refund.gt(0) && order.userId) {
      await creditWallet(tx, order.userId, refund, "refund", {
        note: `Partial refund — ${remaining} undelivered unit(s) of order ${orderCode(order.id)} cancelled`,
        referenceId: order.id,
      });
    }
    if (order.productId) {
      const product = await tx.product.findUnique({ where: { id: order.productId } });
      if (product && (!product.useInventoryStock || product.fulfilmentType === "service")) {
        // Manual-counter products reserved the full quantity at order
        // time: the undelivered remainder goes back on the shelf.
        await tx.product.update({ where: { id: order.productId }, data: { stock: { increment: remaining } } });
        await adjustVariantStock(tx, product, order.variantLabel, remaining);
      }
      await syncDerivedStock(tx, order.productId);
    }
    const updated = await tx.order.update({
      where: { id: orderId },
      data: { status: "Completed", escrowState: "completed", fundsReleasedAt: new Date() },
    });
    await logOrderEvent(
      tx,
      orderId,
      actor.isAdmin ? "admin" : "buyer",
      "partial_canceled",
      `Remainder cancelled: ${remaining} undelivered unit(s) refunded $${refund.toFixed(2)} to wallet; ${order.deliveredQuantity} delivered unit(s) stay sold`,
    );
    if (refund.gt(0)) await queueRefundIssued(tx, updated, { amount: Number(refund), partial: true });
    if (order.userId) {
      await notify(
        tx,
        order.userId,
        "Remainder cancelled",
        `The remaining ${remaining} unit(s) of your order were cancelled and $${refund.toFixed(2)} was refunded to your wallet. The delivered part is yours to keep.`,
        "payment",
      );
    }
    return updated;
  });
}

async function completeOrder(tx: Tx, orderId: string) {
  const order = await tx.order.findUnique({ where: { id: orderId } });
  if (!order) throw new ServiceError("Order not found", 404);
  if (order.status !== "Delivering") throw new ServiceError("Only a delivered order can be completed", 409);
  const updated = await tx.order.update({
    where: { id: orderId },
    data: { status: "Completed", escrowState: "completed", fundsReleasedAt: new Date() },
  });
  await logOrderEvent(tx, orderId, "system", "completed", "Escrow released — order completed");
  if (order.userId) await notify(tx, order.userId, "Order completed", "Your order is complete. Escrow funds have been released.", "order");
  await queueOrderCompleted(tx, updated);
  return updated;
}

export async function confirmReceipt(orderId: string, userId: string) {
  return withTx(async (tx) => {
    const order = await tx.order.findUnique({ where: { id: orderId } });
    if (!order) throw new ServiceError("Order not found", 404);
    if (order.userId !== userId) throw new ServiceError("Not your order", 403);
    return completeOrder(tx, orderId);
  });
}

export async function adminCompleteOrder(orderId: string) {
  return withTx((tx) => completeOrder(tx, orderId));
}

export async function adminRefundOrder(orderId: string) {
  return withTx(async (tx) => {
    const order = await tx.order.findUnique({ where: { id: orderId } });
    if (!order) throw new ServiceError("Order not found", 404);
    if (order.paymentStatus !== "paid") throw new ServiceError("Only a paid order can be refunded", 409);
    return refundOrderToWallet(tx, order, `Admin refund for order ${orderCode(order.id)}`);
  });
}

// ─── Disputes ──────────────────────────────────────────────────────────────

export async function openDispute(orderId: string, userId: string, reason: string) {
  if (!reason.trim()) throw new ServiceError("Please describe the problem", 422);
  if (reason.length > 2000) throw new ServiceError("Please keep the description under 2,000 characters", 422);
  return withTx(async (tx) => {
    const order = await tx.order.findUnique({ where: { id: orderId } });
    if (!order) throw new ServiceError("Order not found", 404);
    if (order.userId !== userId) throw new ServiceError("Not your order", 403);
    if (order.paymentStatus !== "paid") throw new ServiceError("Only paid orders can be disputed", 409);
    if (!["PREPARING", "Delivering", "Completed"].includes(order.status)) throw new ServiceError("This order cannot be disputed in its current state", 409);
    // Z2U parity (2026-12-05): after-sales disputes close 72 hours
    // after delivery — after that the delivery is deemed accepted.
    // Undelivered orders carry no deadline: a buyer who never
    // received anything can always open one.
    if (disputeWindowClosed(order.deliveredAt)) {
      const deadline = disputeDeadlineFor(order.deliveredAt as Date);
      throw new ServiceError(
        `The dispute window for this order closed on ${deadline.toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })} — disputes can be opened within 72 hours (3 days) of delivery. If you still need help, please contact support.`,
        409,
      );
    }
    const existing = await tx.dispute.findUnique({ where: { orderId } });
    if (existing && existing.status !== "resolved" && existing.status !== "closed") throw new ServiceError("A dispute is already open for this order", 409);
    const dispute = existing
      ? await tx.dispute.update({ where: { orderId }, data: { reason: reason.trim(), status: "open", resolution: null, prevStatus: order.status } })
      : await tx.dispute.create({ data: { orderId, userId, reason: reason.trim(), prevStatus: order.status } });
    await tx.order.update({ where: { id: orderId }, data: { status: "Disputed", escrowState: "disputed", disputedAt: new Date() } });
    await logOrderEvent(tx, orderId, "buyer", "dispute_opened", reason.trim().slice(0, 200));
    await notifyAdmins(tx, "Dispute opened", `A dispute was opened for order ${orderCode(orderId)}: ${reason.trim().slice(0, 120)}`, "alert");
    if (order.userId) await notify(tx, order.userId, "Dispute opened", `Your dispute for order ${orderCode(orderId)} is open — escrow is frozen while the store reviews it.`, "alert");
    await queueDisputeOpened(tx, order, reason.trim());
    await queueAdminDisputeAlert(tx, order, reason.trim());
    return dispute;
  });
}

export async function resolveDispute(orderId: string, resolution: "refunded" | "replaced" | "rejected") {
  return withTx(async (tx) => {
    const order = await tx.order.findUnique({ where: { id: orderId }, include: { dispute: true } });
    if (!order) throw new ServiceError("Order not found", 404);
    if (order.status !== "Disputed" || !order.dispute) throw new ServiceError("No open dispute on this order", 409);

    if (resolution === "refunded") {
      const updated = await refundOrderToWallet(tx, order, `Dispute refund for order ${orderCode(order.id)}`, "none");
      await tx.dispute.update({ where: { orderId }, data: { status: "resolved", resolution: "refunded" } });
      await logOrderEvent(tx, orderId, "admin", "dispute_resolved", "Resolved: refunded to wallet");
      await queueDisputeOutcome(tx, order, "refunded");
      return updated;
    }
    if (resolution === "replaced") {
      // Retire the old credentials and assign fresh stock.
      await releaseAssignedInventory(tx, order.id, "flagged");
      const fresh = await tx.order.update({
        where: { id: orderId },
        data: { credentialUsername: null, credentialPassword: null, credentialNotes: null, twoFactorSecret: null, recoveryEmail: null, deliveredQuantity: 0, status: "PREPARING", escrowState: "in_escrow" },
      });
      const productType = order.productId
        ? (await tx.product.findUnique({ where: { id: order.productId }, select: { fulfilmentType: true } }))?.fulfilmentType
        : null;
      if (productType === "service") {
        // A service has nothing to re-assign: it goes back to PREPARING
        // and the store performs the work again (progress + proof).
        await tx.dispute.update({ where: { orderId }, data: { status: "resolved", resolution: "replaced" } });
        await logOrderEvent(tx, orderId, "admin", "dispute_resolved", "Resolved: service will be performed again");
        await queueDisputeOutcome(tx, order, "replaced");
        if (order.userId) await notify(tx, order.userId, "Service will be redone", "Your dispute was accepted — the service will be performed again. Watch the order page for progress.", "delivery");
        return tx.order.findUnique({ where: { id: orderId } });
      }
      const assigned = await autoDeliver(tx, fresh);
      if (assigned < order.quantity) throw new ServiceError("No replacement stock available for this product", 409);
      await tx.dispute.update({ where: { orderId }, data: { status: "resolved", resolution: "replaced" } });
      await logOrderEvent(tx, orderId, "admin", "dispute_resolved", "Resolved: replacement delivered");
      await queueDisputeOutcome(tx, order, "replaced");
      await queueDelivered(tx, order);
      if (order.userId) await notify(tx, order.userId, "Replacement delivered", "Fresh credentials were delivered for your disputed order.", "delivery");
      return tx.order.findUnique({ where: { id: orderId } });
    }
    // rejected → restore the pre-dispute state
    const back = order.dispute.prevStatus || "Delivering";
    const updated = await tx.order.update({
      where: { id: orderId },
      data: { status: back, escrowState: back === "Completed" ? "completed" : "in_escrow" },
    });
    await tx.dispute.update({ where: { orderId }, data: { status: "resolved", resolution: "rejected" } });
    await logOrderEvent(tx, orderId, "admin", "dispute_resolved", "Resolved: dispute rejected, order restored");
    await queueDisputeOutcome(tx, order, "rejected");
    if (order.userId) await notify(tx, order.userId, "Dispute reviewed", "Your dispute was reviewed and closed. If you still need help, contact support.", "alert");
    return updated;
  });
}

// ─── Escrow lazy release + Stripe ─────────────────────────────────────────

export async function maybeReleaseEscrow<T extends { id: string; status: string; escrowState: string; escrowHoldUntil: Date | null }>(order: T): Promise<T> {
  // Fast path on the caller's snapshot: not held, or hold not yet lapsed.
  if (order.escrowState !== "in_escrow" || !order.escrowHoldUntil || order.escrowHoldUntil.getTime() >= Date.now()) {
    return order;
  }
  // WS15-F3: the release is now a single transaction with a conditional
  // state change. The snapshot above is NEVER trusted for the decision:
  // the order (and its dispute) are re-read inside the transaction, and
  // the update only lands if the row is still in_escrow at write time.
  const updated = await withTx(async (tx) => {
    const fresh = await tx.order.findUnique({ where: { id: order.id }, include: { dispute: true } });
    if (!fresh) return null;
    if (fresh.escrowState !== "in_escrow") return null;
    if (!fresh.escrowHoldUntil || fresh.escrowHoldUntil.getTime() >= Date.now()) return null;
    // Delivered precondition, explicit: escrow releases only for orders
    // the buyer actually received something on — never for orders still
    // being prepared (their hold lapsing is an aging/refund question,
    // not a release).
    const delivered = !!fresh.deliveredAt || fresh.deliveredQuantity > 0;
    if (!delivered) return null;
    // An open dispute freezes escrow: never release over a live dispute.
    if (fresh.dispute && fresh.dispute.status !== "resolved" && fresh.dispute.status !== "closed") return null;
    const claimed = await tx.order.updateMany({
      where: { id: fresh.id, escrowState: "in_escrow" },
      data: { status: "Completed", escrowState: "completed", fundsReleasedAt: new Date() },
    });
    if (claimed.count !== 1) return null; // a concurrent transition won; it owns the side effects
    // Audit event, notification and completion email are written in the
    // SAME transaction as the state change. There is deliberately no
    // .catch(() => {}) swallow: order_events has no unique constraint
    // to collide with, and if any write fails the whole release rolls
    // back and is retried on the next read/sweep instead of leaving a
    // completed order with a silently missing audit trail.
    await logOrderEvent(tx, fresh.id, "system", "completed", "Escrow hold lapsed after delivery — auto-completed");
    if (fresh.userId) {
      await notify(tx, fresh.userId, "Order completed", "Your order is complete. Escrow funds have been released.", "order");
    }
    const released = { ...fresh, status: "Completed", escrowState: "completed", fundsReleasedAt: new Date() };
    await queueOrderCompleted(tx, released as typeof fresh);
    return released;
  });
  return (updated as unknown as T) ?? order;
}

// ─── Auto-cancel of stale undelivered orders (Z2U parity) ──────────
// Z2U cancels an order the seller has not processed within the
// promised delivery time + 24 h and refunds the buyer. ASO mirrors
// it: a PAID order that is still undelivered (status New Order /
// PREPARING, nothing delivered, no open dispute) once
// paidAt + the product's delivery ETA + 24 h grace has passed is
// cancelled, the full escrow is refunded to the buyer's wallet in
// the same transaction (ledger row via creditWallet), reserved stock
// and the coupon are released, and buyer + admins are notified.
// Runs lazily on order reads (like maybeReleaseEscrow) and from the
// maintenance cron. The transactional guard mirrors
// maybeReleaseEscrow: the snapshot is never trusted — state is
// re-read and the transition is claimed conditionally, so exactly
// one concurrent sweep performs the refund.

interface StaleOrderSnapshot {
  id: string;
  status: string;
  paymentStatus: string;
  escrowState: string;
  deliveredQuantity: number;
  deliveredAt: Date | null;
  paidAt: Date | null;
}

export async function maybeAutoCancelStaleOrder<T extends StaleOrderSnapshot>(order: T): Promise<T> {
  // Fast path on the caller's snapshot: cheap state checks, plus the
  // grace period alone must already have elapsed. The exact deadline
  // (with the product's real ETA) is recomputed inside the
  // transaction — the snapshot only decides whether to look.
  if (order.paymentStatus !== "paid") return order;
  if (order.escrowState !== "in_escrow") return order;
  if (!["New Order", "PREPARING"].includes(order.status)) return order;
  if (order.deliveredQuantity > 0 || order.deliveredAt) return order;
  if (!order.paidAt) return order;
  if (order.paidAt.getTime() + AUTO_CANCEL_GRACE_MS >= Date.now()) return order;

  const updated = await withTx(async (tx) => {
    const fresh = await tx.order.findUnique({
      where: { id: order.id },
      include: { dispute: true, product: { select: { deliveryEtaHours: true } } },
    });
    if (!fresh) return null;
    if (fresh.paymentStatus !== "paid" || fresh.escrowState !== "in_escrow") return null;
    if (!["New Order", "PREPARING"].includes(fresh.status)) return null;
    if (fresh.deliveredQuantity > 0 || fresh.deliveredAt) return null;
    if (!fresh.paidAt) return null;
    // An open dispute freezes the order — never cancel over one.
    if (fresh.dispute && fresh.dispute.status !== "resolved" && fresh.dispute.status !== "closed") return null;
    const deadline = autoCancelDeadlineFor(fresh.paidAt, fresh.product?.deliveryEtaHours);
    if (deadline.getTime() > Date.now()) return null;

    // Conditional claim: exactly one concurrent sweep wins; the
    // loser performs no refund and writes no events.
    const claimed = await tx.order.updateMany({
      where: {
        id: fresh.id,
        paymentStatus: "paid",
        escrowState: "in_escrow",
        status: { in: ["New Order", "PREPARING"] },
        deliveredQuantity: 0,
      },
      data: { status: "Canceled" },
    });
    if (claimed.count !== 1) return null;

    const amount = dec(fresh.totalPrice);
    // Free orders never took money — the cancel leaves no wallet trace.
    if (fresh.userId && amount.gt(0)) {
      await creditWallet(tx, fresh.userId, amount, "refund", {
        note: `Auto-cancel refund for order ${orderCode(fresh.id)} — not delivered within the promised time`,
        referenceId: fresh.id,
      });
    }
    // Nothing was delivered: any reserved inventory units go back to
    // the available pool, and the manual stock counter is restored in
    // full (the whole quantity was still undelivered).
    await releaseAssignedInventory(tx, fresh.id, "available");
    if (fresh.productId) {
      const product = await tx.product.findUnique({ where: { id: fresh.productId } });
      if (product && (!product.useInventoryStock || product.fulfilmentType === "service")) {
        await tx.product.update({ where: { id: fresh.productId }, data: { stock: { increment: fresh.quantity } } });
        await adjustVariantStock(tx, product, fresh.variantLabel, fresh.quantity);
      }
    }
    await releaseCoupon(tx, fresh);
    const cancelled = await tx.order.update({
      where: { id: fresh.id },
      data: { paymentStatus: "refunded", escrowState: "refunded" },
    });
    await syncDerivedStock(tx, fresh.productId);
    await logOrderEvent(
      tx,
      fresh.id,
      "system",
      "auto_canceled",
      `Not delivered within the promised window — auto-cancelled and $${amount.toFixed(2)} refunded to the buyer's wallet`,
    );
    if (fresh.userId) {
      await notify(
        tx,
        fresh.userId,
        "Order cancelled — refund issued",
        `The store didn't deliver your order ${orderCode(fresh.id)} within the promised time, so it was cancelled automatically and $${amount.toFixed(2)} was refunded to your wallet.`,
        "payment",
      );
    }
    await notifyAdmins(
      tx,
      "Order auto-cancelled",
      `Order ${orderCode(fresh.id)} was auto-cancelled — not delivered within the promised window. $${amount.toFixed(2)} was refunded to the buyer.`,
      "alert",
    );
    await queueRefundIssued(tx, cancelled, { cancelled: true });
    return cancelled;
  });
  return (updated as unknown as T) ?? order;
}

export async function markStripePaid(sessionId: string, paidAmountTotalCents?: number | null) {
  const order = await prisma.order.findUnique({ where: { stripeSessionId: sessionId } });
  if (!order) throw new ServiceError("No order for this Stripe session", 404);
  // Problem hunt L7 (2026-12-09): settle ONLY when the amount Stripe
  // actually collected matches the order total. The session is created
  // server-side from the order, so a mismatch means the session was
  // not created for this order (or was tampered with) — never mark
  // paid on a partial or foreign payment. A missing amount_total
  // (older sessions) keeps the previous behaviour rather than
  // stranding a legitimately paid order. Idempotency note:
  // markPaidAndDeliver already no-ops for an order that is paid.
  if (paidAmountTotalCents != null) {
    const paidUsd = new Prisma.Decimal(paidAmountTotalCents).div(100);
    const expected = dec(order.totalPrice);
    if (paidUsd.minus(expected).abs().gt(new Prisma.Decimal("0.01"))) {
      console.error(
        `[stripe] amount mismatch for order ${order.id}: session paid $${paidUsd.toFixed(2)}, order total $${expected.toFixed(2)} — NOT settling`,
      );
      throw new ServiceError("Paid amount does not match the order total", 409);
    }
  }
  return withTx((tx) => markPaidAndDeliver(tx, order.id, "stripe"));
}

/** Credit a wallet top-up paid by card (Stripe webhook, purpose=topup).
 *  Idempotent on the Stripe session id: Stripe may deliver the same
 *  event more than once, and the ledger row keyed by referenceId =
 *  session id is the guard — a repeat delivery credits nothing. */
/**
 * wallet_transactions.reference_id is a UUID column, but a Stripe
 * session id ("cs_live_…") is not a UUID — writing it raw made Prisma
 * reject the insert, so the idempotency guard below could never work
 * (found in the WS1 hardening review, 2026-12-05). The reference stored
 * is a deterministic UUID derived from the session id: the same
 * session always maps to the same reference, so the guard and the
 * partial unique index (migration 20261205_topup_reference_unique)
 * both bite. The raw session id stays traceable in trx_id.
 */
function stripeSessionRef(sessionId: string): string {
  const h = crypto.createHash("sha256").update(`stripe-topup:${sessionId}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

export async function creditStripeTopup(userId: string, amountUsd: number, sessionId: string) {
  const amount = dec(amountUsd);
  if (amount.lte(0)) throw new ServiceError("Invalid top-up amount", 422);
  const referenceId = stripeSessionRef(sessionId);
  try {
    return await creditStripeTopupTx(userId, amount, sessionId, referenceId);
  } catch (err) {
    // Unique-index backstop: a concurrent duplicate delivery lost the
    // race at insert time — the credit already landed exactly once,
    // so return its row instead of erroring the webhook.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      const existing = await prisma.walletTransaction.findFirst({
        where: { referenceId, type: "topup" },
      });
      if (existing) return existing;
    }
    throw err;
  }
}

async function creditStripeTopupTx(userId: string, amount: Prisma.Decimal, sessionId: string, referenceId: string) {
  return withTx(async (tx) => {
    const existing = await tx.walletTransaction.findFirst({
      where: { referenceId, type: "topup" },
    });
    if (existing) return existing;
    await creditWallet(tx, userId, amount, "topup", {
      method: "card",
      note: "Wallet top-up by card",
      trxId: sessionId,
      referenceId,
    });
    await notify(tx, userId, "Wallet topped up", `$${amount.toFixed(2)} was added to your wallet.`, "payment");
    return tx.walletTransaction.findFirst({ where: { referenceId, type: "topup" } });
  });
}
