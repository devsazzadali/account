import type { Metadata } from "next";
import { TrackOrderForm } from "./TrackOrderForm";

export const metadata: Metadata = {
  title: "Track Your Order",
  description:
    "Check the status of your Account Store One order with your order number and the email you used at checkout — no account needed.",
};

export default function TrackPage() {
  return (
    <div className="container mx-auto px-4 max-w-7xl py-12">
      <div className="max-w-xl mx-auto">
        <h1 className="text-2xl sm:text-[1.7rem] font-display font-extrabold text-ink tracking-tight leading-tight">
          Track Your Order
        </h1>
        <p className="mt-2 text-sm text-slate-500 leading-relaxed">
          Enter the order number from your confirmation (it looks like{" "}
          <span className="font-bold text-slate-700">#AS-1A2B3C4D</span>) and the email
          address you used at checkout. For your security, both must match the order
          before any status is shown.
        </p>
        <TrackOrderForm />
        <p className="mt-8 text-xs text-slate-400 leading-relaxed">
          Signed in instead? Your orders — including the Credential Vault with your
          delivered logins — live under <span className="font-semibold">My Dashboard → My Orders</span>.
        </p>
      </div>
    </div>
  );
}
