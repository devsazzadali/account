# AccountStoreOne — Premium Mint Design Applied (2026-12-01)

Owner order 2026-12-01 22:57 (WhatsApp): take the attached mint/teal reference
design (desktop + mobile home, desktop + mobile product page), elevate it to a
more premium finish, and apply it. This supersedes the pending Z2U-red concept,
which was **not** used.

**Status: built and verified locally. NOT pushed, NOT deployed** (Vercel paused
until 2026-12-04; go-live needs the owner's separate word).
**Local review server left running: http://localhost:3100** (production build,
`npm run start`, port 3100).
**Build: clean** — `npm run build` (prisma generate + tsc + next build) passed
with no errors.

Screenshots in `shots/`: home / category / product / reviews-tab / login at
desktop 1440px, home / product at mobile 390px, plus full-page captures.

---

## What changed, per surface

### Global theme (`src/app/globals.css`)
- Shadow tokens deepened into layered, green-tinted stacks (same token names —
  every existing surface lifted together): cards now float on the mint wash;
  new `--shadow-glow` reserved for primary CTAs.
- `.btn-primary` is now a deep-green gradient (#17a35f → #0e7a44) with an inset
  top highlight and a soft glow on hover — the mockups' tactile green button.
- Body ambience restored and enriched: fixed mint bloom washing down from the
  top + a teal whisper at the right edge over a near-white base.

### Header (`Header.tsx`, `AnnouncementBar.tsx`)
- Fallback logo mark is now the mockup's gradient green tile with a storefront
  glyph (an admin-uploaded logo still wins, as before).
- Desktop text nav added with only real destinations: **Marketplace** (/),
  **My Account** (/dashboard or /login), **Help** (/faq). The wallet-balance
  pill and avatar menu were already real and are unchanged.
- Mobile: a mint→teal gradient band under the logo row carries a white search
  pill (opens the same search modal) — the mobile mockup's header block.
- Announcement bar restyled to a deep-green gradient band (still CMS-driven;
  renders only when the admin enables it).

### Home (`Banner.tsx`, `StorePage.tsx`, `MainContent.tsx`, `Sidebar.tsx`)
- Hero: the built-in default headline is now the reference's marketing line,
  buy-side adapted — **"Buy Digital Accounts, Instantly & Securely"** (an
  admin-set CMS headline still overrides it). Added the hero search pill
  (real form over the existing SearchContext — submitting switches to the
  Search Results view, verified) and the three trust chips: Instant Delivery
  (on instant-delivery items) / Secure Escrow / 24/7 Support.
- Layout went full-width like the mockups (no left rail). The store-profile
  sidebar — real `/api/store/stats` content — now closes the home as a
  3-column band (Profile / About / Buyer Protection) under the catalog.
- Category pills: **real categories with real product counts** (All 190,
  Disney+ 24, CapCut 8, …), horizontally scrollable, deep-green active pill;
  shown on the home view and inside the category view. The old underline tab
  row naming non-existent categories ("Items / Money / Boosting") was removed.
- Product grids widened to 4 columns on xl. Product cards restyled to the
  mockup: cover inset on a soft mint mat with rounded corners, category
  eyebrow, title, **real rating row** (below), delivery badge, price, quantity
  stepper and Buy Now (behaviour unchanged). The redundant "Sold by" block was
  removed from cards (single-vendor store; identity lives in header/hero/band).
- Home reviews section: star rows now render **each review's own rating**
  (previously five stars were painted on every review regardless of score).

### Category / listing view (`MainContent.tsx`)
- Same real pill row for switching categories in place; filter panel and the
  Accounts/Subscriptions segmented control retinted to the mint system;
  results grid 4-up on xl. All filters unchanged functionally.

### Product page (`ProductDetailsPage.tsx`, `product/[id]/page.tsx`,
`store-data.ts`)
- **Rating under the title**: real aggregate from the reviews table
  (server-computed). Verified on the Netflix listing: ★4.5 (2 reviews).
  No reviews → no rating row, anywhere.
- **Stock line**: "● In stock · 990 available" — the product's real stock,
  stated plainly. This replaces the old Stock Intelligence banner, whose bar
  measured stock against an invented capacity of 100.
- **Key Features checklist** (mockup element) built only from real product
  attributes: fulfilment type + its delivery line, escrow policy, delivery ETA
  (when set), warranty days (when set).
- **Tabs restructured to the mockup**: Details (description + delivery +
  buyer protection) / Specifications (real spec values, when present) /
  Reviews (N) (the real review list + aggregate) / FAQ (only when the
  category carries admin FAQ data — see "left out" below).
- Variant selector restyled to the mockup's pills (selected = green gradient).
- Buy card: gradient top accent, price + "USD · One-time purchase", and the
  mockup's **wallet balance line** — the signed-in buyer's real balance from
  `/api/wallet` with an Add funds link (hidden for signed-out visitors),
  followed by the escrow-protection line.
- Mobile: sticky buy bar is now the mockup's floating pill (Total + Buy Now);
  the bottom tab bar steps aside on product/checkout pages so the two never
  stack (previously they overlapped).

### Mobile tab bar (`StoreChrome.tsx`)
- Now the mockup's four tabs: **Home / Orders / Wallet / Profile**, each
  deep-linking to its real dashboard tab with correct single-active state.
  (The old "Explore" action tab was dropped — search now lives in the mobile
  header band and hero.) Storefront shell background is the mint wash gradient.

### Footer (`Footer.tsx`)
- Mint-tinted gradient, trust pills (instant delivery / escrow), gradient
  back-to-top with the CTA glow. Links unchanged (all real pages).

---

## Mockup elements → real data sources

| Mockup element | Data source used |
|---|---|
| Rating stars + "(N reviews)" on cards & product page | `reviews` table aggregate (visible only), via one grouped query in `store-data.ts`; hidden when count = 0 |
| Review cards (home + product Reviews tab) | Real `reviews` rows (username, rating, comment, date, admin reply) |
| "In stock · N available" | `products.stock` (or the selected variant's stock) |
| Duration / option pills | `products.variants` (label + priceDelta + stock) — renders only when a product defines variants |
| Category pills | `categories` table + live per-category product counts |
| Key Features checklist | `products.fulfilmentType` (via the F-27 `deliveryInfo` source of truth), `deliveryEtaHours`, `warrantyDays`, store escrow policy |
| Specifications tab | `products.specs` values labelled by the category `attributeSchema` (legacy "--- Properties ---" fallback kept) |
| Wallet balance line / header wallet pill | `/api/wallet` (signed-in customers only) |
| Store stats band (orders, rating, dispute rate) | `/api/store/stats` — unchanged, pre-existing real aggregates |
| "N+ Acquisitions" on product page | Real delivered/completed order count (pre-existing) |
| Hero headline / subheadline / badge | Storefront CMS settings (defaults adapted buy-side) |

## Left out — no real data source (nothing fabricated)

- **Duration pills as a selector on the product page**: the catalog models
  durations as *separate products* (e.g. "B1G IPTV — 1 Month / 3 Months /
  6 Months / 12 Months") and **0 of 190 products define `variants`**. The
  variant pill UI is built and wired to the real field; it appears the moment
  a product actually carries variants. Sibling durations were not cross-linked
  (that would change data flow, which was frozen).
- **Cover thumbnail gallery**: products carry a single cover image
  (`products.image`); there is no gallery field, so no thumbnail row was faked.
- **FAQ tab**: wired to the category's `faqData`, but all 33 categories
  currently store zero FAQ entries, so the tab does not render today. It
  appears automatically once an admin adds category FAQs. (The site-wide
  /faq page is unaffected.)
- **"Most Popular" / "Best Value" pill badges** from the mockups: editorial
  claims with no data source — not rendered. The product's real `badge`
  field (e.g. "BEST SELLER", "VERIFIED") renders as before.
- **"Categories" header link**: no standalone category route exists;
  categories live on the home page (pill row). No dead link was added.
- Mockup claims not adopted: "Trusted by 10,000+ users", "Save up to 30%",
  "Refund within 24h" — none are store facts/policy as written.

## Honesty fixes folded in
- Home review cards previously painted 5 stars on every review; they now show
  each review's stored rating.
- The product page stock banner's percentage bar (stock ÷ invented 100
  capacity) was replaced by the plain real count.

## Verification (Playwright, production build on :3100)
- **0 pageerrors** on: desktop home, desktop product, desktop login, mobile
  home, mobile product.
- **Images paint**: after a scroll-through, home = 16/16 images with
  naturalWidth > 0 on both desktop and mobile; product cover 1/1 on both.
  (First-pass audits flagged below-fold lazy images; every flagged cover URL
  was confirmed HTTP 200 with the right content type, and all painted after
  scroll — no broken images.)
- **Regression spot-checks**: login page renders its form; Buy Now on the
  product page lands on `/login?next=%2Fcheckout%2F<productId>` (the designed
  signed-out flow — checkout itself is untouched); `/dashboard?tab=wallet`
  signed-out redirects to login as designed (wallet page itself is behind
  auth and no demo credentials were available to this agent — the wallet
  *line* on the product page uses the same `/api/wallet` read the header
  chip already exercises in production code).
- Hero search verified live: typing "netflix" + Search switches to the
  results view ("Matching Offers" shown).
- Category pill verified live: Netflix pill → listing view, "SHOWING 25
  RESULTS", filters and segmented control intact.
- Service fee / payment display: untouched (no checkout, order, wallet,
  escrow, admin, or settings code was modified).

## Files changed (this design pass)
`src/app/globals.css` · `src/components/Header.tsx` · `AnnouncementBar.tsx` ·
`Banner.tsx` · `MainContent.tsx` · `Sidebar.tsx` · `StoreChrome.tsx` ·
`Footer.tsx` · `src/screens/StorePage.tsx` · `ProductDetailsPage.tsx` ·
`src/app/(store)/product/[id]/page.tsx` · `src/lib/store-data.ts` ·
`src/lib/store-types.ts`

## Notes for go-live
- Nothing was committed, pushed, or deployed. The working tree also still
  holds the 2026-11-29 fix round, untouched by this pass.
- One pre-existing display kept as-is: product cards still show the seeded
  `sold` counter ("14163 sold") — that predates this design pass and the
  fix round left it; changing the store's social-proof policy is an owner
  decision, not a design one.
- Infra note: the sandbox's system Chromium (/opt/meta-chromium/chrome)
  currently refuses to start ("Hatch WebGL domain policy is required") — the
  old diag rig hits the same wall. Screenshots were taken with Playwright's
  bundled Chromium instead.
