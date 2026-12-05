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
//
// Failure isolation (WS3 R-4): every order is processed inside its own
// try/catch. One poisoned order must never abort the sweep, block later
// orders day after day, or skip the mail flush — failures are collected
// and reported in the response (207 when anything failed) and logged
// server-side with the order id.

import crypto from "node:crypto";
import { prisma } from "@/src/lib/db";
import { maybeReleaseEscrow } from "@/src/lib/order-service";
import { flushEmailOutbox } from "@/src/lib/mailer";
import { serverError } from "@/src/lib/api-error";

export const maxDuration = 60;

// Bounded per run (WS3 R-13): a growing backlog is worked off across runs
// instead of one invocation running until the platform kills it mid-loop.
const SWEEP_TAKE = 200;

export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    return Response.json({ error: "CRON_SECRET is not configured" }, { status: 503 });
  }
  // Timing-safe comparison (WS1 finding): hash both sides to a fixed
  // length and compare in constant time.
  const provided = Buffer.from(req.headers.get("authorization") || "");
  const expected = Buffer.from(`Bearer ${secret}`);
  const providedHash = crypto.createHash("sha256").update(provided).digest();
  const expectedHash = crypto.createHash("sha256").update(expected).digest();
  if (!crypto.timingSafeEqual(providedHash, expectedHash)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  // WS14-F1/F2 + WS15-F3: select EVERY in_escrow order past its hold —
  // no status filter. The old `status: "Delivering"` filter silently
  // skipped any delivered order whose status had moved on, and coupled
  // the sweep to one step of the state machine. Eligibility (delivered,
  // no open dispute, still in_escrow) is decided by maybeReleaseEscrow's
  // transactional guard, which re-reads each order before acting.
  let eligible;
  try {
    eligible = await prisma.order.findMany({
      where: { escrowState: "in_escrow", escrowHoldUntil: { lt: new Date() } },
      orderBy: { escrowHoldUntil: "asc" },
      take: SWEEP_TAKE,
      select: { id: true, status: true, escrowState: true, escrowHoldUntil: true, deliveredAt: true, deliveredQuantity: true },
    });
  } catch (err) {
    return serverError("cron/maintenance:find-eligible", err);
  }

  let released = 0;
  const failed: { id: string; error: string }[] = [];
  for (const order of eligible) {
    try {
      const before = order.escrowState;
      const after = await maybeReleaseEscrow(order);
      if (before === "in_escrow" && after.escrowState === "completed") released += 1;
    } catch (err) {
      const name = err instanceof Error ? err.name : "UnknownError";
      console.error(`[cron/maintenance] escrow release failed for order ${order.id}:`, err);
      failed.push({ id: order.id, error: name });
    }
  }

  let emailFlush: "ok" | "failed" = "ok";
  try {
    await flushEmailOutbox();
  } catch (err) {
    emailFlush = "failed";
    console.error("[cron/maintenance] email outbox flush failed:", err);
  }

  const anyFailure = failed.length > 0 || emailFlush === "failed";
  return Response.json(
    {
      ok: !anyFailure,
      escrow_released: released,
      escrow_checked: eligible.length,
      escrow_failed: failed,
      email_flush: emailFlush,
      has_more: eligible.length === SWEEP_TAKE,
    },
    { status: anyFailure ? 207 : 200 },
  );
}
