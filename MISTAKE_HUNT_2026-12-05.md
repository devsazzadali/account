# AccountStoreOne — HUMAN-LOGIC MISTAKE HUNT
**Date:** 2026-12-05 (audit window ~14:53–15:05 Dhaka) · **Site:** https://www.accountstoreone.com · **Mode:** AUDIT ONLY — no code or data changed.
**Method:** live pages fetched as a guest (home, product ×3, FAQ, About, Terms, Privacy, Buyer Protection, Pricing, login, signup), public APIs (`/api/db/products`, `/api/store/stats`, `/api/store/activity`, `/api/payments/config`, `/api/db/reviews`), source review in `~/workspace/accountstoreone`, and one throwaway buyer account created → inspected → deleted zero-trace (verified: sign-in rejected, session dead after deletion).
**Not re-reported:** everything Phase 2 verified fixed (covers serving, forgot-password, manual-payment chain, manager API isolation, $NaN ledger, humanised order-event labels, invoice placeholder-email guard, guest chat sign-in prompt, branded 404, /seller redirects, checkout's manual-top-up explanation). Items owned by lanes already running are in the Appendix, not the ranking.

⚠️ **Audit-window caveat:** the 1,000-order load test was running during this audit. Order totals (348), the activity feed, and one home-page review are contaminated by it; the load-test lane cleans its own artefacts. Every finding below is independent of the load test unless explicitly marked.

---

## RANKED FINDINGS (worst first)

### 1. The store's reputation is borrowed: 10 of its 11 reviews are imported Z2U reviews, displayed as this store's own "Verified Buyer" reviews
- **What a human sees:** Home page "Customer Reviews" and the store card ("Total reviews 11 · Average rating 5.0 · Positive 100%") present glowing 5-star reviews as this store's track record. Each is badged **"Verified Buyer"**.
- **Why it's wrong:** The review rows are imports from Z2U — a different marketplace, about a different seller's service there (`username: "Z2U · Imran3***n35"`, `product_id: null`, `order_id: null`, `user_id: null`, all dated 2026-11-06/07, all 5★). Before today's load test, this store had **zero** reviews from its own buyers. The About page simultaneously promises: *"Ratings and review counts on this site come from real orders and real reviews — we do not publish invented numbers."* The site breaks its own honesty pledge on its home page.
- **Where:** Guest · home page reviews section + store sidebar card · all viewports. The store-wide 5.0 average / 100% positive derives substantially from these imports.
- **Evidence:** `GET /api/db/reviews` (buyer session): 11 rows — 10 with `username` starting `Z2U ·`, ratings [5,5,5,5,5,5,5,5,5,5]; the only non-Z2U row is today's load-test review. Home HTML extraction shows `Z2U · Imran3***n35 … Verified Buyer`.
- **Fix:** Remove the Z2U imports from the store's review pool (or label them plainly as platform-imported testimonials with no "Verified Buyer" badge and exclude them from the store's rating aggregates). Until real reviews exist, show the honest empty state the Buyer Protection page already promises ("we show a dash rather than an invented number").

### 2. TEST payment details are live on the production wallet page — buyers are told to send real money to a test account
- **What a human sees:** A signed-in buyer opening Wallet → Add Money is shown: Bank Transfer — *"TEST DETAILS … Account name: TEST ACCOUNT, Bank: Test Bank, Account number: 0000000000, SWIFT: TESTXXXX"*; Wise — *"test@example.com"*; Payoneer — *"test@example.com"*.
- **Why it's wrong:** The store is live and the claim flow works. A real buyer who follows the page literally sends money to a non-existent account, or pays and can never be verified. Placeholder data in the one place real money moves is the most dangerous leftover class there is. (Set today for testing, with real details promised later — but it is buyer-visible *now*, on the handover day.)
- **Where:** Buyer (signed-in) · Wallet / top-up claim flow · all viewports. Served publicly to any signed-in account via `GET /api/payments/config` → `manual.methods[].details`.
- **Evidence:** Live config response quoted above (fetched 2026-12-05 ~14:56).
- **Fix:** Replace with the real receiving details before any real buyer is sent to the page; until then, hide the details block behind the existing "details being updated — contact support" state rather than showing test values. Add a launch-checklist gate: no `TEST`/`example.com` strings reachable in payment config.

### 3. "Instant delivery" is promised everywhere — and not one product is delivered instantly
- **What a human sees:** Hero: *"Buy Digital Accounts, Instantly & Securely"*; hero trust card: *"Instant Delivery — On all instant-delivery items"*; footer chip: *"Instant delivery on instant items"*; login panel: *"Automatic delivery when stock is available"*; 77 product descriptions begin *"Instantly Delivery"* — on the very same product pages whose delivery box says *"Manual delivery — the store sends your credentials after payment is verified"* with an ETA of ~1 hour.
- **Why it's wrong:** All 190 products are `fulfilment_type = manual`. There is no instant-delivery item in the store, and no automatic assignment on payment. A first-time buyer reasonably expects credentials in seconds and instead waits ~1 hour — the exact gap that produces "scam?" anxiety and disputes in this product category.
- **Where:** Guest + buyer · home hero, footer (every page), login page, 77/190 product pages · all viewports.
- **Evidence:** `/api/db/products` census: `fulfilment_type` = manual ×190; descriptions containing "instant" = 77 (e.g. Disney+ Basic — 1 Month: *"Disney / Works on: Windows / Instantly Delivery / 30 Days"* while its own page states Manual Delivery twice). Home/login HTML extractions quoted above.
- **Fix:** Scrub "instant/automatic" from hero, footer chip, and login panel (replace with the true promise: "manual delivery, typically within ~1 hour, escrow-protected"); strip "Instantly Delivery" from imported descriptions (see #16) or override the delivery line at render with the product's real fulfilment type.

### 4. The product page's sticky bar calls the price "Total" — checkout then charges $0.50 more
- **What a human sees:** On Disney+ Basic — 1 Month, the bottom bar and buy box say **"Total $2.20"** with a Buy Now button. Checkout totals **$2.70** ($2.20 + $0.50 service fee) — 23% more than the "Total" they just read.
- **Why it's wrong:** The service fee itself is honestly disclosed at checkout and on /pricing. The defect is the word: the product page labels a subtotal as the Total. A buyer who notices feels tricked at the exact moment of payment; one who doesn't has been mislabelled-to.
- **Where:** Guest + buyer · product page sticky buy bar (mobile + desktop) · every product.
- **Evidence:** Parent proof walk (checkout total $2.70 for the $2.20 product); source `src/screens/ProductDetailsPage.tsx` — the bar renders label `Total` over `unitPrice * qty` with no fee.
- **Fix:** Relabel the bar to the price ("Price") or show the true total incl. the flat fee ("$2.70 incl. $0.50 service fee"). One word or one line — but the number next to "Total" must be the number charged.

### 5. Catalog price inversions: longer plans cost less than shorter ones — and one product is listed twice at two prices
- **What a human sees** (same product family, side by side in the category):
  - **Disney+ Basic:** 1 Month $2.20 · 2 Months **$3.85** · 3 Months **$3.30** (cheaper than 2!) · 6 Months **$26.36** (8× the 3-month price; 4× the per-month rate of the 1-month plan).
  - **HBO Max Standard (No Ads), shared ×2:** 3 Months $3.30 vs 6 Months **$2.20** — twice the duration for less money.
  - **HBO Max Basic (With Ads), shared ×2:** 3 Months $2.73 vs 6 Months **$2.20**.
  - **Paramount+ Premium (No Ads), shared ×4:** 6 Months $2.50 vs 12 Months **$2.20**.
  - **Disney+ Duo Premium / Trio Premium:** 1 Month and 2 Months both $2.20 — the second month is free, unexplained.
  - **Duplicate listing:** "FuboTV Pro — 3 Months" appears **twice**, both active, at **$12.00 and $20.00**, with nothing visible to tell them apart.
- **Why it's wrong:** A buyer comparing durations — the single most common comparison in this catalog — concludes the store's prices are random or rigged, and either overpays (6-month Disney at $26.36) or assumes the cheap long plan is a trap. The FuboTV duplicate makes two honest buyers pay different prices for the identical titled product.
- **Where:** Guest + buyer · category listings + product pages · all viewports.
- **Evidence:** Full-catalog sweep of `GET /api/db/products` (190 rows) run for this audit; pairs quoted verbatim from the data. (Netflix families show similar patterns but mix shared/personal variants, so only same-title/same-type pairs are listed.)
- **Fix:** Owner/data pass over the imported price ladder: for each family, price must rise with duration and per-month price must fall (or hold). Merge the FuboTV duplicate into one listing at one price. Add an import-time sanity check that flags duration/price inversions before a listing goes active.

### 6. Every product page opens by telling the buyer the store has done 0 orders and has 0 reviews
- **What a human sees:** The seller trust card on each product page first renders **"Orders Done 0 · Reviews 0"** (rating shows a dash, the Disputes pill blank) until the stats call returns — and permanently if that call is slow or fails. The store's real figures at audit time were 183 completed orders and 11 reviews.
- **Why it's wrong:** The home sidebar handles the same data with a skeleton; this card hard-codes 0 as its empty state. On a slow phone connection — most of this store's traffic — the buyer deciding whether to trust the store reads "this store has never completed an order" at the exact moment of decision. It also contradicts the home page's own store card.
- **Where:** Guest + buyer · every product page · worst on mobile/slow networks.
- **Evidence:** Live SSR extraction of two product pages: *"AS Account Store One Verified Store — Avg. Rating 0 Orders Done 0 Reviews — Disputes 90d"*. Source `src/components/ProductTrustSystem.tsx`: `value={String(stats?.completed_orders ?? 0)}` and `?? 0` for reviews — zero is the designed pre-load state.
- **Fix:** Render dashes or a skeleton until stats arrive (mirror the Sidebar's pattern); never render a numeric 0 that isn't the real value.

### 7. Terms of Service and Privacy Policy still sell Stripe card payments that do not exist
- **What a human sees:** Terms §3: *"Payment options are: (a) card via Stripe — you pay on Stripe's secure checkout page… (b) store wallet… Wallet balances are funded by card top-ups."* Terms §4: *"When delivery stock is available, assignment is automatic on payment confirmation."* Privacy: card payments *"are processed by Stripe"*, wallet *"funded by card top-ups"*, and sign-in identity via *"Google or GitHub"*.
- **Why it's wrong:** The store takes no card payments at all (FAQ: *"we do not take card payments"*; Pricing: *"we do not take card or local mobile-money payments"*), wallet top-ups are manual bank/Wise/Payoneer transfers, delivery is never automatic, and GitHub sign-in is not offered. The legal pages — the ones a buyer quotes back in a dispute — describe a different store than the FAQ, the Pricing page, and reality.
- **Where:** Guest + buyer · /terms, /privacy · all viewports.
- **Evidence:** Live page extractions quoted above (fetched 2026-12-05).
- **Fix:** Rewrite Terms §3–§4 and the Privacy payment paragraphs to the manual model (the FAQ's wording is already correct — reuse it); drop GitHub or add the provider.

### 8. The signup page sells a global marketplace that doesn't exist
- **What a human sees:** *"Start Your Premium Journey Today… Create an account to unlock exclusive access to the most coveted digital assets in the industry. Global Marketplace — Access accounts from sellers worldwide. Join the elite community of digital asset owners. Verified Platform · Secure Cloud · 2026 Edition."*
- **Why it's wrong:** This is a single-seller store; its own About page stresses *"Unlike a marketplace, there are no third-party sellers here."* The signup page — the last thing a new buyer reads before handing over an email — promises sellers worldwide that the buyer will never meet, in hype language ("elite", "most coveted") no other page uses.
- **Where:** Guest · /signup side panel · desktop (panel) — the mobile form inherits the page title/branding.
- **Evidence:** Live /signup extraction quoted above.
- **Fix:** Replace the panel copy with the store's real story (single verified seller, escrow on every order, credentials in your vault) — the login panel's bullets are close; align both.

### 9. "24/7 Support" is claimed with nothing behind it
- **What a human sees:** Home hero card: *"24/7 Support — Help whenever you need it"*; login panel: *"24/7 support from your dashboard"*.
- **Why it's wrong:** This is a one-seller store; no support hours are published anywhere (`support_hours` is unset/null in the store stats), and no rota exists that a buyer could hold the store to. The first buyer who messages at 4 a.m. and hears nothing for hours has caught the site in a false promise — on a trust-sensitive product.
- **Where:** Guest + buyer · home hero, login page · all viewports.
- **Evidence:** Live home/login extractions; `/api/store/stats` → `support_hours: null`.
- **Fix:** Either publish real support hours and staff them, or soften to the truth ("Support every day — we reply within a few hours") and put the same wording in both places.

### 10. The first featured product on the home page cannot be bought
- **What a human sees:** "Featured List" opens with **ZEVO IPTV — Out of Stock**. Its product page still displays the full trust-badge row including **"Verified Stock"** while the buy area says Out of Stock.
- **Why it's wrong:** The featured slot is the store's own choice of what to show first; leading with the one product that can't be bought wastes the slot and reads as carelessness. A "Verified Stock" badge on an item with zero stock is a badge that means nothing.
- **Where:** Guest + buyer · home Featured List, ZEVO product page · all viewports.
- **Evidence:** Live home extraction (*"Featured List ZEVO IPTV … 10 sold … Out of Stock"* — first card); product `4af8562c…` stock = 0 in the catalog API; product-page extraction shows the badge row incl. "Verified Stock".
- **Fix:** Exclude out-of-stock products from Featured (or restock/remove ZEVO); suppress the "Verified Stock" badge when stock is 0.

### 11. Nearly half the catalog has no real product art — the same generic placeholder tile
- **What a human sees:** 91 of 190 products render the generic green "Account Store One / Digital accounts, delivered instantly" placeholder instead of anything resembling the product being sold.
- **Why it's wrong:** Covers now *serve* correctly (Phase 2), but for half the store the "image" conveys zero information — a buyer browsing Disney+, Netflix and IPTV listings sees the same tile repeated and cannot visually distinguish products. It reads as a half-finished store.
- **Where:** Guest + buyer · home, category, product pages · all viewports.
- **Evidence:** Catalog API census: 91/190 `image` paths are `placeholder-*` files; parent proof-walk screenshots (Disney+ product, home) show the generic tile.
- **Fix:** Generate per-brand cover art for the placeholder set (one designed tile per service brand is enough — the catalog has ~33 categories), or fall back to a clean brand-initial tile that at least names the service.

### 12. Checkout exposes the decorative stock number: "997 in stock"
- **What a human sees:** At checkout, a chip announces e.g. *"997 in stock"* for a specific shared-account listing. Every product in the store sits between 991 and 999 units.
- **Why it's wrong:** Nobody holds 997 identical units of "Disney+ Basic — 1 Month". The number is an import artefact (it ticks down as orders are placed). Home and product pages sensibly hide it ("In stock"); checkout prints it as fact — the one surface where the buyer is about to pay gets the least credible number on the site.
- **Where:** Buyer · checkout step 1 · all viewports. (Phase 2 already noted this as an accepted residual; from the human lens it belongs on the fix list, not the accepted list.)
- **Evidence:** Catalog census: stock distribution {999×54, 998×49, 997×32, 996×15, 995×10, …}; source `src/screens/CheckoutPage.tsx` line ~355: `` `${product.stock} in stock` ``.
- **Fix:** Show "In stock" at checkout like everywhere else; keep the numeric stock as an admin-side figure (and give the admin a real inventory count per listing instead of 999).

### 13. The footer ignores who you are
- **What a human sees:** Signed in or not, the footer offers the same list: **Create Account · My Dashboard · Reset Password · Sign In**. A signed-in buyer is invited to create an account they already have; a guest is offered "My Dashboard" (which bounces them to login).
- **Why it's wrong:** Same class as the (now-fixed) bottom tab bar: UI addressed to a user state the viewer isn't in. It makes the site feel un-thought-through in the one block that appears on every page.
- **Where:** All states · footer on every page · all viewports.
- **Evidence:** Source `src/components/Footer.tsx` — the link lists are static, no session check; live footer extraction identical on guest pages.
- **Fix:** Make the footer auth-aware like the tab bar now is: guests get Create Account / Sign In; signed-in users get My Dashboard / Orders / Wallet; drop "Reset Password" from the footer (it belongs on the login page).

### 14. A manager's own account menu sends them to a door they're forbidden to open
- **What a human sees:** A signed-in manager (moderator) opening the storefront account dropdown gets **Store Console · Order Registry · System Config**. "System Config" leads to Settings — which by the owner's settled rule is full-admin-only (the settings API enforces `requireAdminStrict`; the manager shell is orders-only). The menu promises a surface the role is designed never to reach.
- **Why it's wrong:** Wrong-audience UI in the staff direction: the manager's first exploration of their own menu ends at a restriction, and the labels themselves ("Order Registry", "System Config", role caption "Systems Admin") are engineer-speak for a staff member who thinks in orders and settings.
- **Where:** Manager (moderator) · storefront header account dropdown · desktop.
- **Evidence:** Source `src/components/Header.tsx` — the staff branch (`admin || moderator`) renders all three items including `/admin/settings`; Phase 2 doc records Settings as full-admin-only at page and API.
- **Fix:** For moderators, show only the entries their shell actually contains (Orders, plus sign-out); rename staff labels to plain words (Orders, Settings).

### 15. Checkout makes a signed-in buyer type a "Delivery Email" the store swears it will never use
- **What a human sees:** Step 2 of checkout demands an email address "for delivery" (pre-filled with the account email, editable to anything, order refused without it) — while the FAQ states *"We never send credentials to a different email or over social media"* and the field's own footnote says credentials appear in the vault.
- **Why it's wrong:** The buyer is asked for information the store already has, for a purpose the store's own FAQ disavows. A buyer who types a different email reasonably expects delivery there; the order then records that address as `customer_email` while the credentials actually land in the account vault — a confusion generator at the exact step where clarity matters.
- **Where:** Buyer · checkout step 2 · all viewports.
- **Evidence:** Source `src/screens/CheckoutPage.tsx` — `email` state pre-filled from session, required validation ("Please enter your delivery email"), submitted as `customer_email`; FAQ text quoted above.
- **Fix:** Drop the field (deliver to the account, say so in one line), or lock it to the account email displayed read-only. If a contact-email is genuinely needed, label it "Contact email — your credentials always appear in your order vault, never by email."

### 16. The live activity feed broadcasts buyers' full usernames and purchases
- **What a human sees:** The home page's recent-activity stream names buyers in full — during this audit it read *"loadtest032 bought Dino IPTV…"* (load-test traffic; the lane cleans that) — while the reviews section a few screens down carefully masks names ("Imran3***n35").
- **Why it's wrong:** Two privacy standards on one page. After the load test is cleaned, the feed will broadcast real buyers' full usernames alongside what they bought and when — information the store elsewhere treats as worth masking.
- **Where:** Guest (public) · home activity feed · all viewports.
- **Evidence:** `GET /api/store/activity` returns full `username` values; live home extraction shows masked names in reviews vs unmasked in the feed.
- **Fix:** Mask usernames in the activity feed the same way reviews do (first letters + asterisks), or drop the username and show only product + time.

### 17. Leftover & jargon cluster (one sweep, many small tells)
- **"Initialize Account"** is the desktop header's sign-up button label (mobile sensibly says "Sign Up"). Nobody outside engineering "initializes" an account. *(Header.tsx — still present; Phase 1 flagged it, Phase 2 did not close it.)*
- **Search placeholder:** *"Search accounts, games, subscriptions…"* — the catalog contains no game accounts (33 categories: streaming, IPTV, software). The ⌘K hint also shows on Windows/Android browsers where the key doesn't exist.
- **"Marketplace" naming on a not-a-marketplace:** page titles ("Premium Marketplace"), the home nav item, and product breadcrumbs ("Marketplace / Disney+") all use the word the About page explicitly disowns.
- **"Contact Seller" vs "Contact Store":** product pages say Seller; the home sidebar says Store. One store, two names for the same desk.
- **Phantom tier:** every buyer is labelled "Standard Tier" (header) / account type "Standard" (dashboard); a "Premium" state exists in the data (`is_premium`, crown icon) but no buyer can become Premium by any action in the store — a tier ladder with one rung and no way up.
- **Description debris is also the SEO description:** product meta/JSON-LD description = the raw import fragment (*"Disney\nWorks on:\nWindows\nInstantly Delivery\n30 Days"*), so Google results and shared links show spec-shrapnel instead of a sentence. Includes wrong facts: Disney+ and Shahid claim "Works on: Windows" (TV/phone services), IBO Player's description starts with the word "browser", Paramount+'s with "Allplatform".
- **Grammar on every product page:** *"Delivery within ~1 hours of payment verification."*
- **Where:** all states, all viewports. **Evidence:** live extractions + catalog API + source, as quoted throughout.
- **Fix:** One copy pass with a style rule (plain words a first-time buyer uses: Sign Up, Store, Orders, Settings), a description template rendered from structured fields (service, duration, devices, VPN) instead of the raw import text, and removal of the tier label until a second tier exists.

---

## APPENDIX — already owned by running lanes (verified still open at audit time; not re-ranked)

- **Guest bottom tab bar (the trigger defect):** the fix is present in source (`StoreChrome.tsx` — auth-aware tabs: guests get Home/Shop/Search/Sign In; account tabs only with a session). My guest fetches are SSR/curl and cannot prove the post-hydration client state — a browser pass (hardening WS4 lane) should confirm live, especially that signed-in users still get their tabs.
- **Fake-email registration:** still possible at audit time — I registered `aso.hunt.1205@gmail.com` (an address I do not own) and immediately held a full session with `emailVerified=false`. The WS5 enforcement lane is tasked with the gated fix; until it lands, the owner's "valid email only" rule is not yet true on the live site. My test account was deleted through the in-app flow and verified gone (sign-in → `INVALID_EMAIL_OR_PASSWORD`, old session → 401).
- **Load-test residue visible during the audit** (activity feed names, inflated order counts, one "Lifecycle journey review" on the home page): the load-test lane's cleanup covers its own artefacts. Findings #1 (Z2U reviews) and #2 (TEST payment details) are **not** load-test artefacts and survive that cleanup.
- **Manager dispute-refund authority, CRON_SECRET, real support email, stuck-escrow aging:** unchanged owner-side items from Phase 2 — not human-logic UI mistakes, left to their existing lanes.

## Verified GOOD (checked this audit, no action)
Manual-payment model copy in FAQ and Pricing is accurate and consistent · checkout explains the manual top-up path in plain words when the wallet is short · guest support chat now prompts sign-in instead of swallowing messages · order-history event labels are human sentences · invoice no longer prints the `.example` support address · out-of-stock products expose no buy path · escrow wording (48h after delivery) now agrees across FAQ, Buyer Protection, footer and product pages.
