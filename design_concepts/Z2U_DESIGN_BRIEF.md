# Z2U design brief — observed live 2026-11-29 (browser study of catalog/search/product pages; homepage root was bot-walled, deep pages loaded fine)

Owner direction (2026-11-29 17:33): ASO design should MATCH Z2U's current website phone-page design.

## Palette
- Brand red #EE3524 (Login/Register, Buy Now, search button #E03D26, logo red #E93226/#DD2018, active underlines, Clear All, Lowest Price outline, discount text ~#D33527, back-to-top #FF4128)
- Header bg white #FFFFFF, hairline bottom border, ~no shadow
- Page bg #F7F7FA (pale lavender-grey); category strip bg #EEEEF4; cards white, border ~#E5E5EA
- Text: headings ~#111827, body ~#333333, secondary ~#6B7280, muted heading ~#9AA0A6
- Mint tag pills: bg ~#F6FDFA, text/border ~#3FBF8F (region/type pills: "Global", "Account", "Digital key")
- Discount badge: bg ~#F6E4E3 pale pink, red text ("-34.13%", "-69%")
- Green accents ~#22B573: Chat button, verified check, thumbs-up + "% positive", online dot
- Notice boxes: bg ~#FFF8E6 cream, orange ~#F59E0B heading/border ("Important Notice", "Seller Reminder"); insurance = small red shield icon
- Footer: dark navy #090723; payment strip above it ~#F5F5F7 (Visa/MC/G Pay/Apple Pay/etc.)
- NO star ratings anywhere — trust = green "% positive" + verified check + online dot + delivery/stock pills + insurance shield

## Layout
- Header (single white row): logo (red circle w/ white swirl + bold red wordmark) → hamburger (always visible) → wide dominant search (white, ~6px radius, grey border, "All Categories" dropdown inside right, solid red square search button) → grey pill "EN | USD" → "Become Seller" white pill w/ red border+text → "Login / Register" solid red pill. Mobile: search drops to full-width second row [inference].
- NO hero on browse pages: header → category strip → results directly. Homepage hero NOT observed (bot wall).
- Category strip: horizontal scroll, colorful rounded-square app icons ~56px (radius 10–12px) + short dark labels (Items, Currency, Accounts, Top up, Boosting, Gift Cards, Game Service, Game Coins, CD Keys, Powerleveling, Coaching, Software & Apps); active tile = short red underline bar.
- Section headings: centered BOLD SERIF ("Trending", "All brands: …") + short red underline ~48px.
- Catalog cards: white, ~6px radius, hairline border, ~no shadow; brand title ~15px dark grey + white pill "N Offers".
- Product cards (search): square image top (flag top-left, brand badge top-right), 2-line title, two mint pills (region | type), bottom row: "N Offers" grey pill left; right bold "from $5.27" + grey strikethrough "$8" + red "-34.13%" badge on pale pink.
- Search page: left filter sidebar ~270px (collapsible groups w/ counts), active-filter pill + red "Clear All", "67 Product Contain 101 Offers", list/grid toggle, Sort dropdown.
- Product page: breadcrumb; bold sans H1; image in white rounded bordered box; 3-col icon attribute grid (region/platform/ownership/devices/delivery time/duration/Free Insurance 30 Days); cream Important Notice box (orange heading, Expand pill); "Product Specification" heading w/ small red vertical bar + 2-col bordered table; cream Seller Reminder box. Sticky buy card (white, rounded, hairline, faint shadow): seller avatar (green online dot, shield badge) + name + verified check + flag; green thumbs-up "100%"; green Chat button; "Stock: Tight stock"; qty stepper in light-grey pill; "1 = USD $5.17", strikethrough, red discount badge; big bold price; "Excludes payment processing fees"; full-width red Buy Now + red-outline cart button; red "+5 Offers From $5.17" link.
- Other Sellers: rows = white cards ~8px radius; avatar+name+verified, thumbs-up %; "Delivery Method:" label + bold value; grey pills (Instantly Delivery / stock / Min QTY) + red shield days; right bold price "5.17 USD" + red-outline "Lowest Price" pill; sort radios Recommended (red) / Price Ascending; selected row = green circle-check top-right.
- Bottom nav: NONE observed (desktop DOM); mobile unverified — treat as no bottom nav.
- Vibe: clean, light, airy, flat; radius cards 4–8px, header buttons fully pill; sans UI + serif section headings; red is the single dominant action color; red circular back-to-top bottom-right.
