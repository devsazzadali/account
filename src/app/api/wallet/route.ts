// AccountStoreOne — wallet read + manual top-up claims.
// GET  /api/wallet → { wallet: { balance }, transactions: [...],
//                      pending_topups: [...], claims: [...] } for the user.
// POST /api/wallet → submit a manual top-up claim (owner decision
//      2026-12-05: payments are MANUAL with admin approval). The buyer
//      sends USD by an admin-configured international method, then
//      claims it here with { method, amount, reference, note? }; a full
//      admin verifies the claim in the Payment Verification queue and
//      only then is the wallet credited (see src/lib/manual-payments.ts).
//      Auth is checked FIRST — an unauthenticated POST is a 401, never
//      the old 410 (WS4-F7).

import { getSessionContext, unauthorized, forbidden, isUserBlocked } from "@/src/lib/auth-server";
import { prisma } from "@/src/lib/db";
import { serializeRow, serializeRows } from "@/src/lib/serialize";
import { createTopupClaim, PaymentClaimError } from "@/src/lib/manual-payments";
import { serverError } from "@/src/lib/api-error";

export async function GET(req: Request) {
  const ctx = await getSessionContext(req);
  if (!ctx) return unauthorized();
  const wallet = await prisma.wallet.upsert({
    where: { userId: ctx.user.id },
    update: {},
    create: { userId: ctx.user.id, balance: 0 },
  });
  const transactions = await prisma.walletTransaction.findMany({
    where: { walletId: wallet.id },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  const claims = await prisma.paymentRequest.findMany({
    where: { userId: ctx.user.id, purpose: "topup" },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
  const pendingTopups = claims.filter((c) => c.status === "pending");
  return Response.json({
    wallet: serializeRow(wallet as unknown as Record<string, unknown>),
    transactions: serializeRows(transactions as unknown as Record<string, unknown>[]),
    pending_topups: serializeRows(pendingTopups as unknown as Record<string, unknown>[]),
    claims: serializeRows(claims as unknown as Record<string, unknown>[]),
  });
}

export async function POST(req: Request) {
  // Auth FIRST (WS4-F7): the old handler answered 410 before any auth
  // check, so an unauthenticated caller got "closed" instead of 401.
  const ctx = await getSessionContext(req);
  if (!ctx) return unauthorized();
  if (await isUserBlocked(ctx.user.id)) {
    return forbidden("This account is suspended — top-up claims are unavailable.");
  }
  // Defence in depth (WS5): money claims require a verified email,
  // same rule as orders — see /api/orders.
  if (ctx.profile.role === "user" && !ctx.user.emailVerified) {
    return Response.json(
      { error: "Please verify your email address before submitting a payment claim. Enter the 6-digit code we sent to your inbox from the sign-in screen." },
      { status: 403 },
    );
  }
  const body = await req.json().catch(() => ({}));
  try {
    const claim = await createTopupClaim(ctx.user.id, {
      method: body.method,
      amount: body.amount,
      // Accept the reference under any of the names clients have used.
      reference: body.reference ?? body.trx_id ?? body.trxId,
      note: body.note ?? body.sender_number ?? body.senderNumber,
      proofUrl: body.proof_url ?? body.proofUrl,
    });
    return Response.json(
      {
        ok: true,
        claim: serializeRow(claim as unknown as Record<string, unknown>),
        message: "Claim submitted. Your wallet is credited once the store verifies your payment.",
      },
      { status: 201 },
    );
  } catch (err) {
    if (err instanceof PaymentClaimError) {
      return Response.json({ error: err.message }, { status: err.status });
    }
    return serverError("wallet:claim", err);
  }
}
