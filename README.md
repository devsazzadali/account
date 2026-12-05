# AccountStoreOne

A **single-seller digital-goods storefront**. One owner sells digital
accounts/credentials and services from a catalog imported from Z2U
(name, details, price, category and image kept identical to the source
listing). Buyers pay from an in-store USD wallet, receive credentials from
delivery inventory, and are protected by a 48-hour escrow window.

- **Live:** https://www.accountstoreone.com
- **Stack:** Next.js 15 (App Router) · React 19 · TypeScript · Tailwind CSS 4 ·
  Prisma 6 + Neon Postgres · Neon Auth · Resend (email) · Vercel (hosting)
- **Architecture:** see [ARCHITECTURE.md](./ARCHITECTURE.md) — read it before
  changing anything that touches money, auth, uploads or orders.

## Run locally

Prerequisites: Node.js 20+.

```bash
npm install
cp .env.example .env.local   # fill in real values — never commit this file
npx prisma generate
npm run dev                  # http://localhost:3000
```

Other commands: `npm run build` (prisma generate + next build),
`npm start` (production server), `npx tsc --noEmit` (typecheck).

## Environment variables

`.env.example` is the complete, commented template — every variable the code
actually reads (`src/` + `scripts/`), grouped by purpose. The short version:

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` / `DATABASE_URL_UNPOOLED` | Neon Postgres (pooled / direct for migrations) |
| `NEON_AUTH_BASE_URL` / `NEON_AUTH_JWKS_URL` | Neon Auth endpoint + session verification |
| `CRON_SECRET` | Bearer secret for `/api/cron/maintenance` — the route refuses to run without it |
| `RESEND_API_KEY` (+ `RESEND_FROM`) | Transactional email; without it mail stays queued, never faked as sent |
| `NEXT_PUBLIC_SITE_URL` | Canonical public URL of the store |
| `STRIPE_*` / `PAYPAL_*` | Optional env fallbacks only — payment credentials are primarily managed in Admin → Settings → Payments and stored server-side in the DB |

## First admin (one-time)

There is deliberately **no in-app way to become an admin**. Bootstrap the
first one with:

```bash
FIRST_ADMIN_EMAIL=owner@example.com FIRST_ADMIN_PASSWORD='…' FIRST_ADMIN_NAME='Owner' \
  node --env-file=.env.local scripts/seed-admin.mjs
```

Then sign in at `/login` and open `/admin`. Roles (`user` / `moderator` /
`admin`) are enforced server-side on every route — see ARCHITECTURE.md.

## How money moves (summary)

- **Top-ups are manual:** the buyer sends USD by an admin-configured
  international method (Settings → Payments), submits a claim, and a
  **full admin** approves it in the Payment Verification queue. Approval
  credits the wallet exactly once (compare-and-set) and writes a
  `wallet_transactions` ledger row. Managers never see this queue.
- **Orders** are paid from the wallet (or card where configured).
  `orders.total_price` is the one canonical amount:
  price × quantity + the configurable `service_fee_usd` (default $0.50;
  0 = no fee line). Historical orders are never rewritten.
- **Escrow:** paid funds stay in escrow until the buyer confirms receipt,
  an admin completes the order, or 48h pass after delivery. A dispute
  freezes escrow; resolution is refund-to-wallet or replacement.

Full model, invariants and edge cases: [ARCHITECTURE.md](./ARCHITECTURE.md).

## Deploy

Push to `main` → Vercel auto-deploys (`vercel.json` pins
`framework: nextjs`). After every deploy, verify the product covers:

```bash
node --env-file=.env.local scripts/verify-covers.mjs https://www.accountstoreone.com
```

## Cron

Vercel Cron calls `GET /api/cron/maintenance` daily at 03:00 UTC
(`vercel.json`). It releases lapsed escrow and flushes the email outbox,
and requires `Authorization: Bearer <CRON_SECRET>`.

## Operations scripts (`scripts/`)

| Script | Use |
| --- | --- |
| `seed-admin.mjs` | First-admin bootstrap (above) |
| `apply-migration.mjs <name>` | Apply `prisma/migrations/<name>/migration.sql` to Neon |
| `verify-covers.mjs [base-url]` | Post-deploy check that every product cover resolves |
| `cleanup-to-baseline.mjs` | Restore the handover baseline after QA runs |
| `generate-covers.py` | Regenerate branded product covers (PIL) |

## Where the docs live

- `README.md` (this file) — run / deploy / operate.
- `ARCHITECTURE.md` — system design, auth, payments, escrow, uploads, invariants.
- `EXPERT_PLAYBOOK_2026-12-05.md`, `QA_LIVE_2026-12-05.md`,
  `PHASE2_FIX_2026-12-05.md`, `LOGIN_FIX_2026-12-05.md` — current Dec-2026
  working notes for the in-flight handover; they will be archived once closed.
- Everything older (2026-10/11 reports, QA rounds, migration plans, design
  explorations, one-off scripts) was moved — not deleted — to
  `~/workspace/aso_archive_2026-12-05/`; see its `INVENTORY.md` for the
  full list and the reason for each move.
