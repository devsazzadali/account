-- Z2U parity item 8b (2026-12-05): a top-up claim may carry a payment
-- screenshot instead of (or as well as) a text reference. The image
-- itself lives in the uploads table (purpose "proofs"); this column
-- stores its /api/uploads/<id> URL on the claim so the admin Payment
-- Verification queue can display it next to the claim.
ALTER TABLE "payment_requests" ADD COLUMN IF NOT EXISTS "proof_url" TEXT;
