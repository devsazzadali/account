// AccountStoreOne — Stripe Checkout session creation.
// INERT unless Stripe is enabled AND configured (credentials from the
// admin dashboard Settings → Payments, env as fallback): returns 501
// with a plain "not configured" error and the checkout UI disables the
// card option. No card data ever touches this server; buyers pay on
// Stripe's page and the webhook (/api/payments/stripe/webhook) settles
// the order.

import { getSessionContext, unauthorized } from "@/src/lib/auth-server";
import { prisma } from "@/src/lib/db";
import { getStripeConfig } from "@/src/lib/settings-store";

export async function POST(req: Request) {
  const stripeCfg = await getStripeConfig();
  const secret = stripeCfg.secretKey;
  if (!stripeCfg.enabled) {
    return Response.json(
      { error: "Card payments are not configured on this store yet. Please pay from your wallet balance, or contact support." },
      { status: 501 },
    );
  }
  const ctx = await getSessionContext(req);
  if (!ctx) return unauthorized();
  const body = await req.json().catch(() => ({}));
  const orderId = String(body.order_id || body.orderId || "");
  const order = await prisma.order.findUnique({ where: { id: orderId }, include: { product: true } });
  if (!order) return Response.json({ error: "Order not found" }, { status: 404 });
  if (order.userId !== ctx.user.id) return Response.json({ error: "Not your order" }, { status: 403 });
  if (order.paymentStatus === "paid") return Response.json({ error: "Order is already paid" }, { status: 409 });

  const origin = process.env.NEXT_PUBLIC_SITE_URL || new URL(req.url).origin;
  const form = new URLSearchParams();
  form.set("mode", "payment");
  form.set("success_url", `${origin}/order/${order.id}?stripe=success`);
  form.set("cancel_url", `${origin}/order/${order.id}?stripe=cancelled`);
  form.set("customer_email", ctx.user.email);
  form.set("line_items[0][quantity]", "1");
  form.set("line_items[0][price_data][currency]", "usd");
  form.set("line_items[0][price_data][unit_amount]", String(Math.round(Number(order.totalPrice) * 100)));
  form.set("line_items[0][price_data][product_data][name]", order.product?.title || "Account Store One order");
  form.set("metadata[order_id]", order.id);

  const res = await fetch("https://api.stripe.com/v1/checkout/sessions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${secret}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: form.toString(),
    // Bounded (WS3 R-10): a slow Stripe must fail fast and retryably,
    // not hang the buyer's checkout invocation.
    signal: AbortSignal.timeout(10_000),
  });
  const session = await res.json();
  if (!res.ok) {
    // Provider prose is logged, not forwarded (WS3 R-12): the buyer gets
    // a fixed sentence; Stripe's raw message stays server-side.
    console.error("[stripe] session creation failed:", session?.error?.message || res.status);
    return Response.json({ error: "Card payment could not be started — please try again or use another method." }, { status: 502 });
  }
  await prisma.order.update({
    where: { id: order.id },
    data: { stripeSessionId: session.id, paymentMethod: "stripe" },
  });
  return Response.json({ url: session.url, session_id: session.id });
}
