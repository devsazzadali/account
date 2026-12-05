# AccountStoreOne — Architecture

How the store is put together and the rules that must not be broken.
For run/deploy instructions see [README.md](./README.md).

## Stack

| Layer | Choice |
| --- | --- |
| Framework | Next.js 15 (App Router), React 19, TypeScript |
| Styling | Tailwind CSS 4 (light mint → teal theme) |
| Database | Neon Postgres via Prisma 6 (`@prisma/adapter-neon` + `ws`) |
| Auth | Neon Auth (managed Better Auth); app-level `profiles` rows carry roles |
| Email | Resend, with a DB-backed outbox (queued mail is never faked as sent) |
| Hosting | Vercel — push to `main` auto-deploys; daily cron in `vercel.json` |
| Money | `Prisma.Decimal` end to end; USD only; **international only** — no Bangladeshi gateways |

`next.config.ts` keeps `ws` / Neon / Prisma packages external to the server
bundle (`serverExternalPackages`) — bundling `ws` breaks every Prisma query
in the Next server. Don't remove that.

## Folder map

```
src/
  app/
    (store)/        Storefront pages: home, product, checkout, dashboard,
                    login/signup, order detail + invoice, static pages
    admin/          Admin console shell — /admin and /admin/[tab]
    seller/         Legacy seller routes; single-seller store, they only
                    redirect into the admin console
    api/            Route handlers (see below)
  components/       Shared UI; components/admin/* is the admin console,
                    components/user/* the buyer dashboard pieces
  screens/          Full-page client screens used by the thin app/ pages
  lib/              All server/business logic — routes stay thin and call this
    db.ts / dbclient.ts     Prisma client (serverless Neon adapter)
    auth-server.ts          Session context + role gates
    auth-client.ts / auth-ui.tsx
    order-service.ts        Order state machine, delivery, escrow, disputes
    manual-payments.ts      Manual top-up claim → approval → wallet credit
    settings-store.ts       DB-backed settings (payments config, service fee…)
    mailer.ts / email-templates.ts   Outbox + transactional mail
    fulfilment.ts           Instant / manual / service fulfilment
    store-data.ts           Storefront reads (home, product, ratings, sales)
    storage.ts              Safe localStorage accessors (client)
    totp.ts                 Buyer credential vault (RFC 6238 TOTP)
  middleware.ts     Edge guards (e.g. admin entry redirects)
prisma/
  schema.prisma     The schema — the single source of truth for the data model
  migrations/       Applied via scripts/apply-migration.mjs
scripts/            Ops scripts only (see README table)
public/             Static assets, PWA service worker, robots/sitemap fallbacks
```

API surface (`src/app/api/`): `auth/[...path]` (Neon Auth proxy),
`db/[table]` (guarded generic reads), `orders` + `orders/[id]`,
`wallet`, `payments/*` (config, Stripe session/webhook), `admin/*`
(payments verification, wallet-adjust, users, settings, reports, …),
`coupons`, `reviews`, `messages/ticket`, `upload` + `uploads/[id]`,
`store/*` (stats/activity), `me`, `announcements`, `cron/maintenance`.

## Auth model

- Identity comes from **Neon Auth**. `profiles.id` stores the Neon Auth user
  id (no FK); the profile row carries the app role.
- Roles (`profiles.role`): **`user`** (buyer) · **`moderator`** = *manager* ·
  **`admin`** (full admin).
- **Manager = order management only.** A moderator can work orders and the
  operational queues they are granted, but settings, payment configuration,
  payment-claim approval, coupon deletion, user role changes and the admin
  wallet-adjust rail are **full-admin only**, enforced server-side
  (`requireAdminStrict` in `src/lib/auth-server.ts`), not by hiding UI.
  A suspended moderator loses staff access immediately.
- There is no self-serve path to any staff role. The first admin is created
  only by `scripts/seed-admin.mjs`; later staff are created by an admin.
- Sessions are verified server-side on every API route and in the admin
  layout — never trust a client-supplied role or user id.

## Payments model — manual claims

There is no automatic card rail for wallet funding. The live chain
(`src/lib/manual-payments.ts`):

1. Admin configures international methods (Bank Transfer / Wise / Payoneer…)
   in **Settings → Payments**; methods live in DB settings, env vars are only
   fallbacks.
2. Buyer sends USD by one of those methods, then submits a **claim**
   (method + amount + transfer reference) from the wallet page →
   a `PaymentRequest` row (`purpose: "topup"`, `status: "pending"`).
   At most one live claim per (method, reference) — duplicates get 409.
3. A **full admin** approves or rejects in the **Payment Verification** queue.
   Approval is a compare-and-set on the claim status inside a transaction,
   so a claim can credit **exactly once**: wallet balance update +
   `wallet_transactions` ledger row happen atomically with the status flip.
4. Orders are then paid from the wallet balance (also transactional, also
   ledgered). Refunds go back to the wallet the same way — never "off-book".

Stripe routes (`api/payments/stripe/*`) exist for card checkout/topup where
credentials are configured, and PayPal credentials can be stored, but no
payment method is ever shown to buyers unless real credentials exist —
nothing is faked.

## Escrow model

- A paid order's funds are **held in escrow** (`orders.escrow_state`,
  `escrow_hold_until = delivery + 48h`).
- Release happens when: the buyer confirms receipt, **or** an admin completes
  the order, **or** the 48h hold lapses. Lapse release is done by
  `maybeReleaseEscrow()` in `src/lib/order-service.ts`, which re-reads the
  order inside a transactional guard before acting — callers never release
  on stale state.
- **Disputes freeze escrow** (`escrow_state = disputed`). Resolution is
  refund-to-wallet or replacement delivery; a disputed order cannot be
  auto-released.
- The daily cron (`GET /api/cron/maintenance`, 03:00 UTC, `vercel.json`)
  sweeps every lapsed in-escrow order through the same guarded release and
  flushes the email outbox. It **requires `CRON_SECRET`**: Vercel sends
  `Authorization: Bearer <CRON_SECRET>`; with no secret configured the route
  returns 503 and does nothing — it moves money state, so it is never open.

## Uploads

- User uploads are **DB-backed**: `POST /api/upload` stores the bytes in the
  `Upload` table; there is no reliance on the local filesystem (Vercel's is
  ephemeral).
- Serving is `GET /api/uploads/[id]` with **purpose-based access**, decided
  by the `purpose` the file was uploaded with:
  - `avatars` / `profiles` / `branding` → public (they render on public pages)
  - `messages` → uploader, staff, or a participant of the referencing thread
  - `proofs` → uploader, staff, or the buyer of the order the proof is on
  - anything else → uploader or staff only
- Unauthorised reads of private files return **404** (existence is not
  leaked). Note the implementation detail in that route: the `bytes` column
  is fetched via a raw base64 query, never through the Prisma model (the
  Neon WS adapter cannot serialise Prisma `Bytes`).

## Product covers

- Catalog covers live in the **public Vercel Blob store** under
  `covers/z2u/` (the Z2U import set); product rows reference them by URL/path.
- Every cover render goes through the shared `ProductImage` component, which
  falls back gracefully when an asset is missing instead of showing a broken
  image (lesson of the Dec-2025 cover outage).
- After **every** deploy, run `scripts/verify-covers.mjs` against production
  — it HEADs every distinct `Product.image` and exits non-zero on any miss.

## Key invariants — do not break these

1. **Money is asserted on DB state, never on request data.** Balances,
   claim status, escrow state and order totals are re-read inside the
   transaction that changes them; approvals/releases are compare-and-set.
2. **`orders.total_price` is the one canonical amount** (price × qty +
   the order's stored `service_fee`). The fee comes from the
   `service_fee_usd` setting at creation time (default $0.50, 0 = none) and
   is copied onto the order — later setting changes never rewrite history.
3. **Displayed sales counts are real paid units.** The storefront count is
   computed from actual order quantities (`src/lib/store-data.ts`); the
   imported `products.sold` column is *not* a display source. `sold` is only
   incremented by real delivery paths in `order-service.ts`.
4. **Every wallet movement writes a `wallet_transactions` ledger row** in the
   same transaction as the balance change. No ledger row = the movement did
   not happen.
5. **Stock truth:** when `products.use_inventory_stock` is on, `stock` is a
   derived cache of deliverable inventory (synced by `order-service.ts`) and
   is never hand-edited; oversell is refused transactionally.
6. **Roles are enforced server-side on every route.** UI hiding is not a
   security control, and moderators never reach full-admin rails.
7. **Nothing is faked:** no payment method without real credentials, no
   email marked sent that wasn't, no counters that aren't computed from
   real orders.
