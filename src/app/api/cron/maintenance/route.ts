// AccountStoreOne — scheduled maintenance (Vercel Cron).
//
// Two jobs that previously only happened as a side effect of page views:
//  1. Escrow auto-release — orders delivered and past their hold-until were
//     released lazily by maybeReleaseEscrow() when someone happened to read
//     the order. On a quiet store that left funds stuck in escrow for weeks
//     (audit 2026-11-29: 24 orders in_escrow, 14 of them delivered + lapsed).
//     This sweep runs the same guarded release for every eligible order.
//  2. Email outbox flush — queued mail only drained when a request happened
//     to trigger after(flushEmailOutbox). The cron drains it on schedule.
//
// Auth: Vercel Cron sends `Authorization: Bearer <CRON_SECRET>` when the
// CRON_SECRET env var is set. Without a configured secret the route refuses
// to run at all — it moves money state and sends mail, so it is never open.

import { prisma } from "@/src/lib/db";
import { maybeReleaseEscrow } from "@/src/lib/order-service";
import { flushEmailOutbox } from "@/src/lib/mailer";

export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    return Response.json({ error: "CRON_SECRET is not configured" }, { status: 503 });
  }
  if (req.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  // WS14-F1/F2 + WS15-F3: select EVERY in_escrow order past its hold —
  // no status filter. The old `status: "Delivering"` filter silently
  // skipped any delivered order whose status had moved on, and coupled
  // the sweep to one step of the state machine. Eligibility (delivered,
  // no open dispute, still in_escrow) is decided by maybeReleaseEscrow's
  // transactional guard, which re-reads each order before acting.
  const eligible = await prisma.order.findMany({
    where: { escrowState: "in_escrow", escrowHoldUntil: { lt: new Date() } },
    select: { id: true, status: true, escrowState: true, escrowHoldUntil: true, deliveredAt: true, deliveredQuantity: true },
  });
  let released = 0;
  for (const order of eligible) {
    const before = order.escrowState;
    const after = await maybeReleaseEscrow(order);
    if (before === "in_escrow" && after.escrowState === "completed") released += 1;
  }

  await flushEmailOutbox().catch(() => {});

  return Response.json({ ok: true, escrow_released: released, escrow_checked: eligible.length });
}
