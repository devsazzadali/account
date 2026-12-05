// AccountStoreOne — manual payment chain (owner decision 2026-12-05).
//
// Payments are MANUAL with manual finance/admin approval — there is no
// card rail. The chain, end to end:
//
//   1. Buyer sends USD by an admin-configured international method
//      (Bank Transfer / Wise / Payoneer — Settings → Payments).
//   2. Buyer submits a claim from the wallet page → a PaymentRequest row
//      (purpose "topup", status "pending"). One live claim per
//      (method, reference): a duplicate reference is refused with 409.
//   3. A FULL ADMIN approves or rejects from the Payment Verification
//      queue. Approval credits the wallet EXACTLY ONCE (see the
//      compare-and-set note in reviewTopupClaim).
//
// Money is Prisma.Decimal end to end. Managers (moderators) never reach
// the review path — the admin route gates with requireAdminStrict.

import { Prisma } from "@prisma/client";
import { prisma } from "./db";
import { getManualPaymentConfig } from "./settings-store";

export class PaymentClaimError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

const MAX_TOPUP_USD = 10000;

function cleanText(v: unknown, max: number): string {
  return String(v ?? "")
    .replace(/<[^>]*>/g, "")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, " ")
    .trim()
    .slice(0, max);
}

/**
 * Create a buyer's manual top-up claim.
 *
 * Uniqueness: at most one non-rejected claim may exist per
 * (method, reference). Enforced here with a pre-check inside the create
 * transaction (a rejected claim's reference may be re-submitted after
 * correction), and backed in the database by the partial unique index
 * proposed in the Phase-2 report (payment_requests_method_trx_live_key).
 */
export async function createTopupClaim(
  userId: string,
  input: { method?: unknown; amount?: unknown; reference?: unknown; note?: unknown; proofUrl?: unknown },
) {
  const config = await getManualPaymentConfig();
  if (!config.enabled) {
    throw new PaymentClaimError("Top-ups are currently unavailable. Please contact support.", 403);
  }

  // The method must be one the admin actually configured — the stored
  // label is the configured label, never free buyer text.
  const methodId = cleanText(input.method, 48);
  const method = config.methods.find((m) => m.id === methodId || m.label === methodId);
  if (!method) {
    throw new PaymentClaimError("Please choose one of the listed payment methods.", 422);
  }

  const amountNum = Number(input.amount);
  if (!Number.isFinite(amountNum) || amountNum <= 0) {
    throw new PaymentClaimError("Enter the amount you sent, in USD.", 422);
  }
  if (amountNum > MAX_TOPUP_USD) {
    throw new PaymentClaimError(`Top-up claims are limited to $${MAX_TOPUP_USD.toLocaleString()} per claim.`, 422);
  }
  const amount = new Prisma.Decimal(amountNum.toFixed(2));
  if (amount.lte(0)) {
    throw new PaymentClaimError("Enter the amount you sent, in USD.", 422);
  }

  // Proof screenshot (item 8b, 2026-12-05): the buyer may attach a
  // payment screenshot INSTEAD OF (or as well as) the text reference.
  // The URL must point at an upload the buyer themselves made through
  // /api/upload (purpose "proofs") and the stored bytes must be an
  // image — a claim can never reference someone else's file or a
  // non-image payload.
  let proofUrl: string | null = null;
  let proofUploadId: string | null = null;
  const rawProof = typeof input.proofUrl === "string" ? input.proofUrl.trim() : "";
  if (rawProof) {
    const m = rawProof.match(/^\/api\/uploads\/([0-9a-fA-F-]{36})$/);
    if (!m) {
      throw new PaymentClaimError("That proof image link is not valid. Please attach the screenshot again.", 422);
    }
    const upload = await prisma.upload.findUnique({
      where: { id: m[1] },
      select: { id: true, ownerId: true, mime: true },
    });
    if (!upload || upload.ownerId !== userId || !upload.mime.startsWith("image/")) {
      throw new PaymentClaimError("That proof image could not be verified. Please attach the screenshot again.", 422);
    }
    proofUrl = rawProof;
    proofUploadId = upload.id;
  }

  const reference = cleanText(input.reference, 80);
  if (reference && reference.length < 4) {
    throw new PaymentClaimError("The transfer reference looks too short (at least 4 characters) — check it, or attach a screenshot of your payment instead.", 422);
  }
  if (!reference && !proofUrl) {
    throw new PaymentClaimError("Add your transfer reference / transaction ID, or attach a screenshot of your payment.", 422);
  }
  const note = cleanText(input.note, 300);
  // trx_id is NOT NULL and carries the live (method, trx_id) uniqueness
  // rule, so a proof-only claim stores a per-upload placeholder —
  // unique by construction, and the admin queue shows the screenshot
  // itself as the claim's evidence.
  const storedReference = reference || `PROOF-${proofUploadId}`;

  try {
    const claim = await prisma.$transaction(async (tx) => {
      if (reference) {
        const duplicate = await tx.paymentRequest.findFirst({
          where: { method: method.label, trxId: reference, status: { not: "rejected" } },
          select: { id: true },
        });
        if (duplicate) {
          throw new PaymentClaimError(
            "A claim with this reference has already been submitted for this method. If you made a different payment, check the reference and try again.",
            409,
          );
        }
      }
      return tx.paymentRequest.create({
        data: {
          userId,
          purpose: "topup",
          method: method.label,
          amount,
          trxId: storedReference,
          // The schema's only buyer free-text column; the admin queue
          // labels it "Sender / note".
          senderNumber: note || null,
          proofUrl,
          status: "pending",
        },
      });
    });

    // Item 6b (2026-12-05): a submitted claim must reach the admins —
    // until now it only existed inside the Payment Verification queue,
    // so nobody knew to look. One bell notification per FULL admin
    // (moderators excluded, mirroring the support-message pattern in
    // /api/db/[table]). Best-effort: a notification failure never
    // fails the claim itself.
    try {
      const admins = await prisma.profile.findMany({ where: { role: "admin" }, select: { id: true } });
      const evidence = reference ? `Reference: ${reference}` : "Screenshot proof attached";
      for (const a of admins) {
        await prisma.notification.create({
          data: {
            userId: a.id,
            title: "New top-up claim",
            message: `$${amount.toFixed(2)} via ${method.label} — ${evidence}. Review it in Payment Verification.`,
            type: "payment",
          },
        });
      }
    } catch { /* notification is best-effort */ }

    return claim;
  } catch (err) {
    if (err instanceof PaymentClaimError) throw err;
    // Backstop: the partial unique index (once the PM applies it) turns
    // a lost race into a P2002 — surface it as the same clear 409.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      throw new PaymentClaimError(
        "A claim with this reference has already been submitted for this method.",
        409,
      );
    }
    throw err;
  }
}

/**
 * Approve or reject a top-up claim — EXACTLY ONCE, by construction.
 *
 * The status flip is a compare-and-set: a single conditional
 * `updateMany({ where: { id, status: "pending" } })`. Only the caller
 * whose update reports count === 1 owns the transition; every other
 * caller (double-click, second approver, retry) sees count === 0 and
 * gets a 409 with NO side effects. The wallet credit, ledger row,
 * notification and audit event all live in the SAME transaction as the
 * winning flip, so they commit together or not at all — a double
 * credit is impossible without the flip itself succeeding twice,
 * which the conditional update makes impossible.
 */
export async function reviewTopupClaim(
  admin: { id: string; email: string | null },
  claimId: string,
  approve: boolean,
  adminNoteRaw?: unknown,
) {
  const adminNote = cleanText(adminNoteRaw, 300) || null;

  const updated = await prisma.$transaction(async (tx) => {
    const claim = await tx.paymentRequest.findUnique({ where: { id: claimId } });
    if (!claim) throw new PaymentClaimError("Payment claim not found", 404);
    if (claim.purpose !== "topup") {
      throw new PaymentClaimError("This claim is not a wallet top-up", 422);
    }

    const cas = await tx.paymentRequest.updateMany({
      where: { id: claimId, status: "pending" },
      data: {
        status: approve ? "approved" : "rejected",
        adminNote,
        reviewedAt: new Date(),
      },
    });
    if (cas.count !== 1) {
      throw new PaymentClaimError("This payment was already processed — no further action was taken.", 409);
    }

    let ledgerId: string | null = null;
    let balanceAfter: string | null = null;

    if (approve && claim.userId) {
      const amount = new Prisma.Decimal(claim.amount);
      let wallet = await tx.wallet.findUnique({ where: { userId: claim.userId } });
      if (!wallet) wallet = await tx.wallet.create({ data: { userId: claim.userId, balance: 0 } });

      const credited = await tx.wallet.update({
        where: { id: wallet.id },
        data: { balance: { increment: amount } },
      });
      balanceAfter = new Prisma.Decimal(credited.balance).toFixed(2);

      const ledger = await tx.walletTransaction.create({
        data: {
          walletId: wallet.id,
          amount,
          type: "topup",
          status: "completed",
          method: claim.method,
          trxId: claim.trxId,
          note: `Manual top-up approved — ${claim.method} · Ref ${claim.trxId}`,
          referenceId: claim.id,
        },
      });
      ledgerId = ledger.id;

      await tx.notification.create({
        data: {
          userId: claim.userId,
          type: "payment",
          title: "Wallet topped up",
          message: `$${amount.toFixed(2)} was added to your wallet (${claim.method}, ref ${claim.trxId}).`,
        },
      });
    }

    if (!approve && claim.userId) {
      await tx.notification.create({
        data: {
          userId: claim.userId,
          type: "payment",
          title: "Top-up not verified",
          message:
            `We could not verify your $${new Prisma.Decimal(claim.amount).toFixed(2)} top-up (${claim.method}, ref ${claim.trxId}). ` +
            (adminNote ? `Note from the store: ${adminNote}. ` : "") +
            "Please check the reference and contact support.",
        },
      });
    }

    await tx.auditLog.create({
      data: {
        actorId: admin.id,
        action: approve ? "payment_topup_approved" : "payment_topup_rejected",
        targetTable: "payment_requests",
        targetId: claim.id,
        oldData: { status: "pending" },
        newData: {
          status: approve ? "approved" : "rejected",
          amount: new Prisma.Decimal(claim.amount).toFixed(2),
          method: claim.method,
          trx_id: claim.trxId,
          user_id: claim.userId,
          admin_email: admin.email,
          admin_note: adminNote,
          wallet_transaction_id: ledgerId,
          balance_after: balanceAfter,
        },
      },
    });

    return tx.paymentRequest.findUnique({ where: { id: claimId } });
  });

  return updated!;
}
