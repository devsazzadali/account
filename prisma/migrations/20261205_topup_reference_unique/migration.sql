-- WS1 hardening (2026-12-05): make Stripe top-up idempotency atomic.
-- creditStripeTopup guards on a ledger row keyed by (reference_id = the
-- Stripe session id, type = 'topup'); without a unique index two
-- concurrent webhook deliveries could both pass the check and credit
-- twice. Partial index: only topup rows with a reference are covered,
-- so no other ledger semantics change.
CREATE UNIQUE INDEX IF NOT EXISTS "wallet_transactions_topup_reference_uniq"
  ON "wallet_transactions" ("reference_id", "type")
  WHERE "reference_id" IS NOT NULL AND "type" = 'topup';
