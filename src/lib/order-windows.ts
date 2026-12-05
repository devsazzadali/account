// AccountStoreOne — order time windows (Z2U parity, 2026-12-05).
//
// ONE source for the three buyer-protection clocks, shared by the
// server state machine (order-service) and the buyer order page, so
// the countdown a buyer sees is always the deadline the server
// enforces:
//
//   · Escrow auto-confirm — Z2U confirms receipt automatically 3 days
//     after delivery; ASO mirrors it: escrow releases 72 h after the
//     order is delivered unless the buyer confirms first.
//   · Dispute window — Z2U accepts after-sales disputes within 72
//     hours of delivery; after that the goods are deemed accepted.
//   · Delivery promise — an order the store has not delivered within
//     the product's promised ETA + 24 h grace is auto-cancelled with
//     a full refund to the buyer's wallet (Z2U's stale-order rule).
//
// Pure module (no imports) — safe for client components.

export const ESCROW_HOLD_MS = 72 * 60 * 60 * 1000;
export const DISPUTE_WINDOW_MS = 72 * 60 * 60 * 1000;
export const AUTO_CANCEL_GRACE_MS = 24 * 60 * 60 * 1000;
/** Promised delivery window assumed when a product carries no ETA. */
export const DEFAULT_DELIVERY_ETA_HOURS = 24;

/** The moment the escrow auto-confirm fires for a delivery made at
 *  `deliveredAt` (also the anchor the dispute deadline counts from). */
export function escrowHoldUntilFor(deliveredAt: Date): Date {
  return new Date(deliveredAt.getTime() + ESCROW_HOLD_MS);
}

/** Last moment a buyer may open a dispute for a delivered order. */
export function disputeDeadlineFor(deliveredAt: Date): Date {
  return new Date(deliveredAt.getTime() + DISPUTE_WINDOW_MS);
}

/** True when the dispute window for a delivered order has closed.
 *  Undelivered orders (deliveredAt null) have no deadline — a buyer
 *  who never received anything can always dispute. */
export function disputeWindowClosed(deliveredAt: Date | null | undefined, now: Date = new Date()): boolean {
  if (!deliveredAt) return false;
  return now.getTime() > disputeDeadlineFor(deliveredAt).getTime();
}

/** The moment a paid-but-undelivered order becomes stale: payment
 *  time + the product's promised ETA + the 24 h grace. */
export function autoCancelDeadlineFor(paidAt: Date, deliveryEtaHours: number | null | undefined): Date {
  const etaHours =
    deliveryEtaHours != null && Number.isFinite(deliveryEtaHours) && deliveryEtaHours > 0
      ? deliveryEtaHours
      : DEFAULT_DELIVERY_ETA_HOURS;
  return new Date(paidAt.getTime() + etaHours * 60 * 60 * 1000 + AUTO_CANCEL_GRACE_MS);
}
