import type { Metadata } from "next";
import { ContentPage } from "@/src/components/ContentPage";

export const metadata: Metadata = {
  title: "Frequently Asked Questions",
  description: "How buying, payments, escrow, delivery, wallet top-ups and disputes work at Account Store One.",
};

export default function FaqPage() {
  return (
    <ContentPage
      title="Frequently Asked Questions"
      intro="Straight answers about how this store works — payments, verification, delivery, escrow and refunds."
      sections={[
        {
          heading: "How do I buy something?",
          body: [
            "Create an account, open the product, and click Buy Now. At checkout you will see the exact total before you commit — the price you see is the price you pay, with no service fee added. Placing the order reserves the stock for you; the order sits at Awaiting Payment until you pay.",
          ],
        },
        {
          heading: "Which payment methods can I use?",
          body: [
            "Store wallet: if your wallet balance covers the total, you pay from the wallet at checkout or from the order page — that payment settles instantly. Wallet balances come from verified top-ups and from refunds.",
            "To add money to your wallet, you send a payment — Bank Transfer (USD), Wise or Payoneer — using the payment details shown on the Wallet page, then submit a top-up claim with your transfer reference or a screenshot of your payment. The store verifies the payment and credits your balance (see “How do wallet top-ups work?” below).",
            "This is an international store: all prices and payments are in USD. We accept international bank transfer, Wise and Payoneer; we do not accept local mobile-money payments, and we do not take card payments.",
          ],
        },
        {
          heading: "How long does payment confirmation take?",
          body: [
            "Wallet payments settle instantly — the moment you pay from your balance, the order is marked paid. Top-ups are confirmed by the store: after you submit your claim with the transfer reference, we verify that the money arrived and credit your wallet — you will see the claim's status (Awaiting verification / Credited) on the Wallet page, and the credit appears in your wallet ledger. Your order page updates automatically as soon as the state changes — you do not need to refresh or chase us.",
          ],
        },
        {
          heading: "When do I get my credentials?",
          body: [
            "After your payment is confirmed, the store prepares and delivers your credentials into the Credential Vault on your order page — each product shows its delivery ETA on its page (order delivery is typically within about an hour of payment confirmation, unless the product page states a longer ETA). You get a notification when the credentials are ready. We never send credentials to a different email or over social media.",
          ],
        },
        {
          heading: "What is escrow and the 3-day window?",
          body: [
            "Your verified payment is held in escrow — it is not released to the store until you confirm receipt, or until 3 days pass after delivery. If the delivered credentials do not work, open a dispute from the order page within 72 hours of delivery — after that window the delivery is treated as accepted.",
          ],
        },
        {
          heading: "How do disputes and refunds work?",
          body: [
            "Open a dispute from the order page and describe the problem. We can replace the item with a fresh one from stock, or refund you. Refunds are credited to your store wallet — you will see the credit, with its reason, in your wallet ledger — and you can spend it on any later order.",
          ],
        },
        {
          heading: "How do wallet top-ups work?",
          body: [
            "From your dashboard's Wallet tab, open “Add Money”. Choose a payment method (Bank Transfer (USD), Wise or Payoneer) and send the amount to the payment details shown there. Then submit the claim form with the amount and your transfer reference or transaction ID — or attach a screenshot of your payment instead. The store verifies that the payment arrived and credits your wallet — the claim shows as Credited on the Wallet page and the credit appears in your wallet ledger. If we cannot verify a claim, it is marked Not verified with a note explaining why, and you can re-submit with the corrected reference. Refunds from orders and disputes are also credited to your wallet automatically, and every movement is listed in your wallet ledger.",
          ],
        },
        {
          heading: "Can I cancel an order?",
          body: [
            "Yes. An unpaid order can be canceled from the order page or your order history, and its reserved stock is released. A paid order that has not been delivered yet can also be canceled — the payment is refunded to your store wallet.",
          ],
        },
        {
          heading: "I forgot my password. What now?",
          body: [
            "Use the Forgot? link on the sign-in page — we will email you a reset link. If you signed up with Google, continue with Google instead.",
          ],
        },
      ]}
    />
  );
}
