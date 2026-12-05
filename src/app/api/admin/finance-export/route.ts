// AccountStoreOne — finance export (Z2U alignment P4).
// GET → CSV of settled orders (paid / refunded) with the canonical
// total_price split into subtotal / discount / service fee, so the
// store's books reconcile exactly with what buyers were charged.

import { requireAdminStrict, isResponse } from "@/src/lib/auth-server";
import { prisma } from "@/src/lib/db";
import { SERVICE_FEE } from "@/src/lib/order-service";
import { serverError } from "@/src/lib/api-error";

// Long-running export/report route — explicit budget (WS3 R-13).
export const maxDuration = 60;

function csvCell(v: unknown): string {
  let s = v === null || v === undefined ? "" : String(v);
  // Formula injection (WS1 finding): a cell starting with =, +, -, @ or
  // a control char executes as a formula when opened in Excel/Sheets —
  // neutralise it with a leading apostrophe.
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

async function GET_impl(req: Request) {
  const gate = await requireAdminStrict(req) // Manager scope: finance export is a full-admin surface (managers are order-scoped);
  if (isResponse(gate)) return gate;
  const orders = await prisma.order.findMany({
    where: { paymentStatus: { in: ["paid", "refunded"] } },
    orderBy: { createdAt: "desc" },
    take: 5000,
    include: { product: { select: { title: true } } },
  });
  // Audit trail (WS1 finding): every export is recorded — actor, kind
  // and row count — so a bulk download never leaves the store untraced.
  await prisma.auditLog.create({
    data: {
      actorId: gate.user.id,
      action: "export_finance_csv",
      targetTable: "orders",
      newData: { rows: orders.length },
    },
  }).catch((e) => console.error("[finance-export] audit write failed:", e));
  const header = [
    "order_id", "created_at", "paid_at", "product", "variant", "buyer", "customer_email",
    "quantity", "subtotal", "discount", "coupon_code", "service_fee", "total",
    "payment_status", "payment_method", "status", "escrow_state",
  ];
  const lines = [header.join(",")];
  for (const o of orders) {
    const total = Number(o.totalPrice);
    const discount = Number(o.discountAmount || 0);
    const fee = Number(o.serviceFee ?? SERVICE_FEE);
    const subtotal = total + discount - fee;
    lines.push([
      o.id,
      o.createdAt.toISOString(),
      o.paidAt ? o.paidAt.toISOString() : "",
      o.product?.title || "",
      o.variantLabel || "",
      o.username || "",
      o.customerEmail || "",
      o.quantity,
      subtotal.toFixed(2),
      discount.toFixed(2),
      o.couponCode || "",
      fee.toFixed(2),
      total.toFixed(2),
      o.paymentStatus,
      o.paymentMethod || "",
      o.status,
      o.escrowState,
    ].map(csvCell).join(","));
  }
  return new Response(lines.join("\n"), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="finance-export-${new Date().toISOString().slice(0, 10)}.csv"`,
    },
  });
}

export async function GET(req: Request) {
  try { return await GET_impl(req); } catch (err) { return serverError("admin/finance-export", err); }
}
