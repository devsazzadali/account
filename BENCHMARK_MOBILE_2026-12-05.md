# Benchmark Research — Mobile UX + Premium Design Language for AccountStoreOne

**Date:** 2026-12-05 · **Purpose:** proven patterns from leading international digital-goods marketplaces, turned into (1) a mobile-pattern adopt list and (2) a buildable premium redesign spec for ASO. No code was changed in this run.

## How to read the evidence tags

- **[LIVE]** — verified in this run (2026-12-05) by fetching the site's live pages / search-indexed page content.
- **[KNOW]** — the platform's well-known, long-standing pattern; the text fetches in this run render desktop content and cannot prove mobile-only layout, so mobile-specific claims that rest on general knowledge are marked honestly.

Sites studied: **Z2U** (incl. the real `z2u.com/shop/AccountStoreOne` storefront ASO is modelled on), **G2G**, **Eneba**, **G2A**, **Kinguin**. PlayerAuctions returned HTTP 403 to every fetch in this run, so it was dropped and G2A + Kinguin cover its slot.

**ASO's current state** below is also verified: live fetch of accountstoreone.com today + the owner's own phone screenshot + today's screenshot proof walk.

---

# PART 1 — Per-site pattern summary

## 1. Z2U (z2u.com) — the reference platform

- **Storefront trust header [LIVE]:** the AccountStoreOne shop page leads with a seller-trust block, not products: *Member since 30/08/2021 · Order completion 90.24% · Order dispute rate (last 3 months) 9.07% · Total reviews 19,791 · 98.5% positive (last 90 days) · Store level "Epic"* plus a **Chat** button to the seller. Trust is quantified and sits above the catalogue.
- **Product rows [LIVE]:** title (keyword-rich), **"14,329 Sold"**, price. Sold count is the primary social-proof metric on every listing — price is never shown alone.
- **Homepage [LIVE]:** search-centric hero ("Hot Game" search entry), a **community ratings wall** (short review quote + satisfaction % + seller name + date, repeated), ranked category link lists ("New Game" top-10s), and a region/language/currency switcher (country change requires a verified mobile number).
- **Product page [LIVE]:** description is structured into fixed sections — *Product Features / Important Notes / Delivery* ("Account login details … will be provided by the seller after purchase"). No free-form wall of text.
- **Header/nav [KNOW]:** sticky top header — logo, big search field, Sell on Z2U, messages/orders icons and avatar after login, Sign in/Register for guests. **No bottom tab bar on mobile web**; category browsing goes through search + hamburger.
- **Checkout/trust [KNOW]:** Buy Now flow; payment held by the platform until the buyer confirms receipt — the escrow promise is restated at the order step, not only on marketing pages.

## 2. G2G (g2g.com)

- **Homepage [LIVE]:** search-first hero, **"TOP SEARCHES" chips** under it, then a **visual category tile grid** (Gaming, Software & Apps, Retail, Payment Cards, Telco — each tile has artwork + a one-line description). A **GamerProtect** trust banner is a first-class home section.
- **Category page [LIVE]:** carries its own trust + education block: aggregate **Rating 4.9 (3,677 reviews)**, an escrow explainer ("payment is only released when you confirm delivery"), **14-day insurance**, "200+ payment methods", 24/7 support, and a numbered **"How to Buy" (6 steps)** whose last step is *buyer marks delivered* — the escrow loop is taught on the category page itself.
- **Offers [KNOW]:** offer rows emphasise seller rating, delivery time and stock; filters (delivery time, seller level, price) live in a collapsible filter panel / bottom-sheet on mobile.
- **Header/nav [KNOW]:** sticky header with logo, search, cart, and Sign in/Join for guests; after login — balance, orders, messages, avatar. **No bottom tab bar**; G2G pushes app usage separately rather than imitating an app inside mobile web.
- **Checkout [KNOW]:** Buy Now → single payment page, payment-method list with local methods, order summary always visible; delivery chat with the seller opens right after payment.

## 3. Eneba (eneba.com) — the polish benchmark

- **Listing cards [LIVE]:** the cleanest card system of the set. Square **1:1 cover art**, a **platform chip** (platform icon + name, e.g. "Steam", "Xbox Live"), region line ("United States"), **"From $58.77"**, an **"11% Cashback" pill**, and when discounted a **"−50%" treatment with the original price struck through** ($19.99 → $10.00). Nothing else. Every card is identical in structure, so the grid scans fast.
- **Listing chrome [LIVE]:** "Results found: 10000+" count and a **Sort by** control pinned at the top of the grid; filters are a left rail on desktop that collapses to a filter button/drawer on mobile [KNOW].
- **Product page [LIVE/KNOW]:** product carries a visible **rating (e.g. 4.75/5, 4.62/5 with rating counts)** in search-indexed content [LIVE]; layout is gallery + info column with platform/region/type facts, price with cashback callout, **Add to Cart / Buy Now**, and on mobile the price + buy actions repeat in a **sticky bottom buy bar** [KNOW]. Long SEO description lives *below* the buy zone, never above it.
- **Design language [LIVE/KNOW]:** dark violet brand, generous card radius, soft shadows, one accent colour reserved for price/cashback, dense-but-tidy 2-column mobile grid. Cashback is Eneba's loyalty hook and appears on *every* card — a repeatable, ownable visual device.
- **Header [KNOW]:** logo, dominant search bar, wishlist, cart, account; guests see the same chrome with a sign-in entry — account functions are never dangled in front of guests.

## 4. G2A (g2a.com)

- **Cards [LIVE]:** cover art + title, with loud badges — **"OFFERS FROM 4 SELLERS"** or **"SPONSORED"**. The badge tells you the marketplace shape before you tap.
- **Product page [LIVE]:** a strict **meta block at the top** — *Platform / Can be activated in / Type / Region* — then a **warning callout** for account-type products ("Warning! This is an account, NOT a digital code… you will receive login and password"), then an **offers table**: seller name, **% positive feedback**, sales count, price — cheapest first. Reviews are gated: *"Signed-in customers with at least 1 purchase can review"* and shown with "Verified purchase".
- **Trust [LIVE]:** buyer protection and anti-fraud are sold hard in FAQ content (CNP anti-fraud award, human screening); support = ticket + chatbot. Payment methods include cards, PayPal, wallets **and local methods** (BLIK, iDEAL, Pix…).
- **Loyalty [LIVE]:** G2A Plus strip ("get an 11% discount") is woven into product pages as a slim banner, not a blocking modal.
- **Header/nav [KNOW]:** search-dominant sticky header, categories menu, cart, sign-in; **no bottom tab bar**.

## 5. Kinguin (kinguin.net)

- **Cards [LIVE]:** title written as a **path** — "Spotify Top-Up > Global > Premium Individual 12 Months" (product > region > variant in the title itself), **strikethrough RRP next to sale price** ("67.55 → $50.60"), an **"Add to cart" button on every card**, an **"ACCOUNT" type label** on account products, wishlist hearts, and release-date labels on pre-orders. Rails ("Bestsellers") end in **"See All"**.
- **Header/auth [LIVE]:** sign-in is a modal with **Continue with Google / Facebook** first, "New to Kinguin? Sign up now!" — social login is the primary path, email is secondary.
- **Design language [KNOW]:** bright, game-y, high-contrast price typography; cards are compact and information-dense without looking cluttered because the title-path convention does the organising.

## Cross-cutting mobile facts (all five sites)

1. **None of the five uses an app-style bottom tab bar on mobile web.** Navigation = sticky top header (logo · search · cart/account) + hamburger or category rails. This is unanimous.
2. **Search is the primary navigation.** Every home page is built around one dominant search field, with top-search chips or category tiles under it — never two competing search boxes.
3. **Guests are never shown account furniture.** No Orders/Wallet/Profile entries exist anywhere in guest chrome; guests see Sign in/Join + cart. Account entries appear only after login, inside the header/account menu.
4. **Trust is quantified and placed at the point of decision** — completion %, review counts, escrow explainer, insurance days — on shop headers (Z2U), category pages (G2G) and next to buy buttons, not as decorative hero cards.
5. **Cards are ruthlessly standardised:** image, one or two meta lines, price treatment, one proof metric (sold count / rating / cashback). Anything that doesn't fit the template is cut on mobile.
6. **Account-type products get explicit expectation-setting** (G2A warning callout, Z2U Important Notes) *before* payment.

---

# PART 2 — ADOPT LIST for ASO (mobile patterns)

Each item is implementable as stated; benchmarks proving it in brackets.

### Header & navigation
1. **One sticky header:** logo left, search icon that expands to a full-width field, cart/account right. Guests see **Sign In**; logged-in users see avatar + wallet balance. [Eneba, G2A, G2G, Z2U]
2. **Remove the app-style bottom tab bar**, *or* if it is kept for logged-in users, make it strictly auth-aware — Guest: **Home · Shop · Search · Sign In**; Logged-in: **Home · Shop · Orders · Account** (Wallet lives inside Account). Never render Orders/Wallet/Profile for a guest. [Unanimous benchmark pattern + owner's own ruling today]
3. **One search field only** — in the hero on home, in the header elsewhere. Delete the duplicate. [All five]
4. **Top-search chips** under the hero search ("Netflix", "Disney+", "IPTV", "CapCut Pro"…) — ASO's real top queries. [G2G "TOP SEARCHES", Z2U "Hot Game"]

### Category browsing
5. **Category tiles, not a text list:** 2-column tile grid with artwork, name, product count. [G2G tiles, Eneba]
6. **Category page header block:** category name, product count, aggregate rating, one-line escrow note. [G2G category page]
7. **Sticky filter bar** on category/search results: result count left, **Sort** and **Filter** buttons right; Filter opens a **bottom sheet** (duration chips 1/3/6/12 months, delivery type, price range). [Eneba, G2G]

### Product cards (the Eneba template)
8. Card = **square 1:1 real cover art**; platform/category pill top-left; discount pill top-right; title (2-line clamp); meta line (delivery type · warranty); price row: **bold price + strikethrough original + "N sold"**. Nothing else on mobile. [Eneba, Kinguin, Z2U]
9. **"N sold" on every card** (real counts only — ASO already corrected these to real numbers in Phase 2). [Z2U]
10. If a discount exists, always show the % — never a bare price. [Eneba, Kinguin]

### Product page
11. **Meta block directly under the title:** Type: Account · Delivery: Instant/Manual (~time) · Warranty: N days · Region if applicable. [G2A]
12. **Account-product warning callout** above the buy button: "This is an account, not a code — login details are delivered after payment; do not change credentials unless the description says you may." [G2A, Z2U Important Notes]
13. **Sticky bottom buy bar on mobile:** price (with strikethrough if discounted) + full-width **Buy Now**. The in-page buy box stays for desktop. [Eneba, G2A — KNOW]
14. **Store trust block** (single-vendor adaptation of the Z2U shop header): *Selling since 2021 · Order completion % · N reviews · % positive* + Support button, placed between buy box and description. [Z2U shop page — LIVE]
15. **Structured description:** fixed sections — *What's included / Important notes / Delivery* — in that order; long text never precedes the buy zone. [Z2U, Eneba]
16. **Related items rail** ("See all") + **reviews with Verified Buyer** marks at the bottom. [Kinguin, G2A, Z2U]

### Checkout
17. Single-page checkout: **order summary card first** (product, price, service fee, total — fee visible, not a surprise), payment methods as **selectable rows with icons**; selecting a manual method expands its **account details + reference field inline** (no "details being updated" dead end — details come from Settings, TEST-labelled until real ones are entered). [G2A/Eneba method rows — KNOW; ASO flow verified today]
18. **Escrow line at the pay button:** "Your payment is held in escrow until you confirm delivery." Sticky pay bar with the total. [G2G, Z2U]

### Trust
19. Replace the three stacked hero trust cards with **one slim trust strip** (Instant Delivery · Secure Escrow · 24/7 Support, icon + 3 words each) under the hero — and repeat the escrow element at the buy box and checkout, where it converts. [G2G GamerProtect strip; Z2U/G2G point-of-decision placement]
20. **Reviews wall on home** with rating % + short quote + verified mark, Z2U-style, below best sellers. [Z2U — LIVE]

---

# PART 3 — What ASO does today that NONE of the benchmarks do (removal candidates)

Verified against ASO live today (fetch + owner's phone screenshot + proof walk):

1. **Bottom tab bar showing ORDERS / WALLET / PROFILE to logged-out guests.** No benchmark shows account furniture to guests; no benchmark uses a bottom tab bar on mobile web at all. → Remove for guests (see Adopt #2). *This is the defect the owner flagged himself today.*
2. **Category chips strip clipped/hidden behind the bottom bar** (owner's screenshot: "All / Autodesk / B1G IPTV / Can…" half-covered). A layout collision none of the benchmarks ship. → Fixed automatically if #1 lands; otherwise needs safe-area padding.
3. **Two search boxes on one screen** (header search field *and* a large hero search field, owner's screenshot). Benchmarks: exactly one. → Adopt #3.
4. **A flat text dump of all ~29 categories** ("Browse Categories: Autodesk 2 products, B1G IPTV 4 products, CapCut 8…") as the home page's second section. Benchmarks use visual tiles and curated rails. → Adopt #5.
5. **Raw, unfinished card furniture:** cards literally render the words **"Manual, Price, $5.00, 1"** (delivery type, the label "Price", and a stray quantity "1") before Buy Now [LIVE fetch]. No benchmark exposes scaffolding text like this. → Adopt #8 template deletes all three.
6. **Three large stacked trust cards inside the hero** (Instant Delivery / Secure Escrow / 24/7 Support as full cards) pushing the first product a full screen down on mobile. Benchmarks compress trust into strips/badges. → Adopt #19.
7. **Two floating circular buttons stacked on the right edge** (back-to-top + chat bubble) floating over content. Benchmarks keep at most one support entry point, placed so it never covers cards/nav. → Keep chat only; drop floating back-to-top on mobile.
8. **Placeholder cover art on live products** (`/covers/z2u/placeholder-*.png` served for real listings [LIVE]). Every benchmark card carries real key art. → Content fix: no product goes live without a real cover.
9. **Vague luxury hero copy** ("Discover Premium Excellence", "Elevate your digital presence… pure exclusivity") with no product, price or proof in the first screen. Benchmark heroes are concrete: search + top searches + categories + best sellers with prices. → REDESIGN_SPEC home layout below.
10. **Payment methods that dead-end** ("Payment details for this method are being updated — please contact support before sending" on all three methods, proof walk today). No benchmark lets a buyer reach a payment step with nowhere to send money. → Adopt #17 (TEST details now in place; real details are the owner's to enter).

---

# PART 4 — REDESIGN_SPEC: Premium redesign for AccountStoreOne

Goal: keep ASO's owner-confirmed **mint/green premium identity**, but rebuild composition, cards and rhythm to benchmark standard, so the store *reads* premium instead of *saying* "premium". Every rule below is implementable as written; benchmark sources in brackets.

## 4.0 Global design tokens

**Colour** (deepen the existing mint theme; do not rebrand)
- `ink` — deep green-navy for text/headings (replaces pure black; this is what makes mint feel premium instead of pastel).
- `primary` — the current brand green, reserved for: primary buttons, price, active states. Nothing else competes with it.
- `surface` — soft mint-tinted page background; cards pure white on top of it (Eneba's contrast trick: coloured ground, white cards).
- `accent-warm` — one warm colour (amber) used *only* for discount pills and ratings stars. Two accents maximum, ever. [Eneba: one accent for price/cashback]
- Out of stock / errors use muted red sparingly; success = primary green.

**Typography** (one family, strict scale — the single biggest "basic → premium" lever)
- Display (hero): 28px / 34px, weight 800, `ink`.
- H1 (page titles): 24/30, 800. H2 (sections): 20/26, 700. Section headers always pair with a right-aligned "See all" link [Kinguin].
- Card title: 15/20, 600, **2-line clamp** — titles never stretch cards.
- Body: 14/21, 400. Meta/labels: 12/16, 500, grey-green, uppercase only for pills.
- **Price: 17px, 800, `primary`**; original price 13px strikethrough grey; discount pill 11px 700 white-on-amber.
- Numbers (sold, ratings) use tabular figures so grids align.

**Spacing & shape**
- 4pt base grid: page gutter 16px mobile / 24px desktop; card gap 12px; section vertical rhythm 24px (32px before reviews/footer).
- Card radius **16px**, buttons 12px, pills full-round. One shadow level only: soft, low, wide — or a 1px border on white; never both heavy. [Eneba]
- Tap targets ≥ 44px; primary mobile buttons 48px tall, full-width inside their container.

**Imagery discipline**
- All product covers **1:1 square, real art, same crop** — a grid of mixed/placeholder images is the fastest way to look basic. No cover = product not published. [Eneba, Kinguin]
- Category tiles use one consistent art style (brand-style tiles, G2G-like), not screenshots.

**Iconography & motion**
- One line-icon set (Lucide-style), 1.5px stroke, 20px default; no emoji as UI icons anywhere in chrome.
- Transitions 150–200ms ease-out on hover/press/sheet; **skeleton screens** (grey-mint blocks in the exact card shape) for every grid/list load — never spinners over blank pages. [Premium-store standard; Eneba/Kinguin apps]
- Empty states are designed: small illustration/icon, one sentence, one CTA ("Your wallet is empty — top up", "No orders yet — browse best sellers").

## 4.1 Home

Section order (mobile, top → bottom) — today vs new:

| # | Today | Redesign |
|---|-------|----------|
| 1 | Header with its own search field | Slim sticky header: logo, search icon, Sign In/avatar (+balance when logged in) [Eneba/G2A] |
| 2 | Hero: pill slogan + big headline + vague copy + **second** search box | Compact hero: headline, **one** search field, **top-search chips** [G2G] |
| 3 | Three stacked trust cards | **One-line trust strip**: ⚡ Instant Delivery · 🛡 Secure Escrow · 🎧 24/7 Support [G2G] |
| 4 | "Browse Categories" — flat list of ~29 categories | **Category tile grid** (2-col mobile): art, name, count — top 8 + "All categories" [G2G/Eneba] |
| 5 | Per-category product rows for many categories | **Best Sellers** grid (Eneba card template, sold counts) [Z2U/Kinguin] |
| 6 | — | **Top categories as rails** (Netflix, Disney+, IPTV): 1 row each + See all [Kinguin] |
| 7 | Reviews (6 recent, plain list) | **Reviews wall**: rating % big, short quotes, Verified Buyer [Z2U] |
| 8 | Footer | Footer with payment-method icons + support links |

Why: the first mobile screen must contain *search + one product with a price* — today it contains zero products. [All benchmarks]

## 4.2 Category / search results

- Header block: category name (H1), "N products", aggregate rating stars + count, one-line escrow note. [G2G]
- **Sticky sub-header:** horizontal duration chips (All · 1 · 3 · 6 · 12 months) + right-aligned Sort / Filter buttons; Filter = bottom sheet. [Eneba]
- Grid: 2 columns mobile, Eneba card template (Adopt #8), skeleton on load, "no results" empty state with a clear-filters CTA.
- Pagination becomes **infinite scroll with a loading skeleton row** (mobile) / numbered pages (desktop). [KNOW: Eneba/G2A mobile behaviour]

## 4.3 Product page

Top → bottom (mobile):
1. Breadcrumb-lite: ← Category name.
2. Cover (1:1, real art) with discount pill; below it thumbnails only if >1 image.
3. Title (H1, 2 lines max shown), rating stars + review count + "N sold" on one meta line. [Z2U/Eneba]
4. **Meta block** (icon rows): Type: Account · Delivery: Instant or Manual (~X hrs) · Warranty: N days. [G2A]
5. **Warning callout** (account products): amber-tinted box, Adopt #12 text. [G2A]
6. **Buy box:** price row (price + strikethrough + % pill), quantity stepper if applicable, **Buy Now** (primary) — and **sticky bottom buy bar** mirrors it once scrolled. [Eneba]
7. **Store trust block:** "Account Store One — selling since 2021 · completion % · N reviews (% positive)" + Support button. [Z2U shop header]
8. **Delivery & warranty block:** how delivery works, escrow steps in 3 numbered lines. [G2G "How to Buy" compressed]
9. Description in fixed sections: *What's included / Important notes / Description*. [Z2U]
10. Reviews (Verified Buyer marks), then **Related items** rail. [G2A/Kinguin]

## 4.4 Checkout

- One page, three stacked cards: **(1) Order summary** — cover thumb, title, price, service fee line, total (fee shown openly; benchmarks hide nothing at this step). **(2) Payment method** — selectable rows with icons (Wallet balance first if logged in, then manual methods); selecting a manual method expands **its account details + a reference/paste field inline**; TEST-labelled details until the owner enters real ones. **(3) Buyer details/notes** if needed.
- **Sticky bottom pay bar:** total + "Pay $X.XX" + the escrow sentence in 11px above the button: *"Held in escrow until you confirm delivery."* [G2G/Z2U]
- Success state is a designed page: big check, order number, "what happens next" 3 steps, button to order tracking — not a toast.

## 4.5 Buyer dashboard

- Top: **wallet balance card** (balance big, Top up + history actions) — the wallet is ASO's centre of gravity, so it leads. [G2G/Z2U logged-in chrome puts balance first]
- Quick tiles row: Orders · Wallet · Support · Settings (icons, 2×2 or 4-across).
- **Orders list as cards:** cover thumb, title, status pill (Paid / Delivering / Delivered / Completed / Disputed), date, price; delivered orders show **Confirm receipt** (escrow release) + **Open dispute** as clear actions. [G2G escrow loop]
- Empty states per Adopt-token rules; verification banner (Verify email) stays slim and dismissible, above content, never a blocking wall for browsing.

## 4.6 Admin-lite (owner manages from his phone)

- Same tokens, denser: **payment-request queue as cards** — buyer, amount, method, reference, time waiting; **Approve / Reject** as two clear buttons; approving credits the wallet in the same action (already built in Phase 2 — this is presentation only).
- Orders list with status filter chips; product list with stock/status toggles; everything reachable in ≤2 taps from an admin home that leads with *pending counts* (claims waiting, orders to deliver) as big tappable numbers.
- No desktop tables squeezed onto mobile — cards only.

## 4.7 Build order (for the mobile-fix workstream)

1. Tokens + card template (4.0, Adopt #8) — everything else inherits from these.
2. Header + guest/logged-in nav states (Adopt #1–#3) — kills the owner's flagged defect.
3. Home recomposition (4.1) incl. trust strip + tiles.
4. Category sticky filter/sort + bottom sheet (4.2).
5. Product page: meta block, warning callout, sticky buy bar, trust block (4.3).
6. Checkout summary + inline manual-method details + sticky pay bar (4.4).
7. Dashboard + admin-lite card layouts (4.5–4.6).
8. Polish pass: skeletons, empty states, real covers for every live product, icon sweep.

*End of report.*
