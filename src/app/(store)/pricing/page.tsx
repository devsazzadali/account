import type { Metadata } from "next";
import Link from "next/link";
import { ShieldCheck, Landmark, ReceiptText, Wallet } from "lucide-react";
import { getPaymentConfig } from "@/src/lib/settings-store";

// Pricing must never drift from the checkout: the fee shown here is
// read from the same payments config the checkout totals use.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Pricing",
  description:
    "How pricing works at Account Store One: the product price plus one flat service fee, manual payment by bank transfer, Wise or Payoneer, and 48-hour escrow buyer protection on every order.",
};

export default async function PricingPage() {
  const config = await getPaymentConfig().catch(() => null);
  const fee = typeof config?.service_fee === "number" ? config.service_fee : 0.5;

  return (
    <div className="min-h-screen font-sans">
      {/* Premium-mint hero — same system as the rest of the store. */}
      <div className="relative overflow-hidden bg-[linear-gradient(180deg,#eafaf1_0%,#f2faf5_70%,#f7faf8_100%)] border-b border-slate-900/[0.07]">
        <div className="absolute top-[-40%] right-[-10%] w-[45%] h-[180%] bg-primary-500/10 blur-[100px] rounded-full pointer-events-none"></div>
        <div className="max-w-3xl mx-auto px-4 py-14 relative">
          <div className="flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.25em] text-primary-700 mb-4">
            <ReceiptText size={13} className="text-primary-600" /> Account Store One
          </div>
          <h1 className="text-4xl font-display font-bold tracking-tight text-slate-900">Pricing</h1>
          <p className="text-slate-500 text-sm leading-relaxed mt-4 max-w-2xl">
            Simple, flat pricing. Every product shows its full price on its page, checkout shows the
            exact total before you commit, and there are no hidden charges anywhere.
          </p>
        </div>
      </div>

      <div className="max-w-3xl mx-auto px-4 py-12 space-y-10">
        <section>
          <h2 className="text-lg font-black text-slate-900 tracking-tight mb-3 flex items-center gap-3">
            <span className="w-1.5 h-5 rounded-full bg-primary-500" /> What you pay
          </h2>
          <div className="bg-white rounded-[1.75rem] border border-slate-900/[0.07] shadow-card p-6 sm:p-8 space-y-3 tabular-nums">
            <div className="flex justify-between text-sm">
              <span className="text-slate-500 font-medium">Product price (as listed on the product page)</span>
              <span className="font-bold text-slate-900">$X.XX</span>
            </div>
            <div className="flex justify-between text-sm">
              <span className="text-slate-500 font-medium">Service fee (flat, per order — any quantity)</span>
              <span className="font-bold text-slate-900">${fee.toFixed(2)}</span>
            </div>
            <div className="flex justify-between text-sm">
              <span className="text-slate-500 font-medium">Buyer Protection (escrow)</span>
              <span className="font-bold text-emerald-600">FREE</span>
            </div>
            <div className="pt-3 border-t border-slate-100 flex justify-between">
              <span className="font-black text-slate-900 text-sm uppercase tracking-wide">Total</span>
              <span className="font-bold text-slate-900">product price + ${fee.toFixed(2)}</span>
            </div>
          </div>
          <p className="text-sm text-slate-600 leading-relaxed mt-4">
            The service fee is one flat charge per order — it does not grow with quantity, and a
            $0.00 product is charged no fee at all. If a coupon applies, the discount comes off the
            product price before the total is shown. The total on the checkout page is the total
            you pay — nothing is added afterwards.
          </p>
        </section>

        <section>
          <h2 className="text-lg font-black text-slate-900 tracking-tight mb-3 flex items-center gap-3">
            <span className="w-1.5 h-5 rounded-full bg-primary-500" /> How payment works
          </h2>
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="bg-white rounded-[1.75rem] border border-slate-900/[0.07] shadow-card p-5">
              <Landmark className="text-primary-600 mb-3" size={20} />
              <h3 className="text-sm font-bold text-slate-900 mb-1.5">1 · Send a manual payment</h3>
              <p className="text-[13px] text-slate-500 leading-relaxed">
                Top up your store wallet by Bank Transfer (USD), Wise or Payoneer, using the payment
                details on the Wallet page. This is an international store — all prices are in USD,
                and we do not take card or local mobile-money payments.
              </p>
            </div>
            <div className="bg-white rounded-[1.75rem] border border-slate-900/[0.07] shadow-card p-5">
              <ReceiptText className="text-primary-600 mb-3" size={20} />
              <h3 className="text-sm font-bold text-slate-900 mb-1.5">2 · Submit your reference</h3>
              <p className="text-[13px] text-slate-500 leading-relaxed">
                File the top-up claim with the amount and your transfer reference. The store verifies
                the payment and credits your wallet — the credit appears in your wallet ledger.
              </p>
            </div>
            <div className="bg-white rounded-[1.75rem] border border-slate-900/[0.07] shadow-card p-5">
              <Wallet className="text-primary-600 mb-3" size={20} />
              <h3 className="text-sm font-bold text-slate-900 mb-1.5">3 · Pay from your wallet</h3>
              <p className="text-[13px] text-slate-500 leading-relaxed">
                Pay for any order from your wallet balance at checkout. Wallet payments settle
                instantly, and refunds are credited back to the same wallet.
              </p>
            </div>
          </div>
        </section>

        <section>
          <h2 className="text-lg font-black text-slate-900 tracking-tight mb-3 flex items-center gap-3">
            <span className="w-1.5 h-5 rounded-full bg-primary-500" /> Escrow protection is included
          </h2>
          <p className="text-sm text-slate-600 leading-relaxed mb-3">
            Every paid order is held in escrow at no extra cost. The payment is released 48 hours
            after delivery — or earlier when you confirm receipt — and opening a dispute inside
            that window freezes the release while the store reviews. If the delivered item does not
            work, you get a replacement or a refund to your wallet.
          </p>
          <div className="flex items-center gap-3 bg-primary-50 border border-primary-100 rounded-2xl p-4">
            <ShieldCheck className="text-primary-600 shrink-0" size={20} />
            <p className="text-[13px] text-slate-600 leading-relaxed">
              Full details live on the{" "}
              <Link href="/buyer-protection" className="font-bold text-primary-700 hover:underline">Buyer Protection</Link>{" "}
              page, and the{" "}
              <Link href="/faq" className="font-bold text-primary-700 hover:underline">FAQ</Link>{" "}
              answers the common payment questions.
            </p>
          </div>
        </section>
      </div>
    </div>
  );
}
