# AccountStoreOne — Weekly Security Pass

Owner order 2026-12-05: periodically try to hack the site, find weaknesses, fix them.
Live target since the 2026-12-09 XeonBD cutover: https://accountstore.silixen.shop
(www.accountstoreone.com is a frozen Vercel copy; passive checks only there).

---

## 2026-12-12 (first weekly run, ~03:30 +06)

Method: non-destructive live pass with 4 throwaway accounts created and deleted
zero-trace in the same run (buyer A/B, manager, admin + 1 signup-injection probe),
plus source audit of the auth/db/orders/upload routes. Baseline before/after
identical: profiles 8, orders 75, wallets 8, notifications 478, messages 1,
uploads 91, reviews 10, wallet_transactions 125, order_events 294,
email_outbox 471, audit_logs 16. Residue check = 0. Product stock/sold touched
by test orders restored.

### Findings found + fixed (all re-tested live after deploy, BUILD_ID yYHYejve4tCNRIfoGYrhX)

1. **HIGH — Manager could read every buyer's delivered credentials.**
   `GET /api/db/orders?limit=500` as manager returned all 75 orders, 34 with
   `credential_password` (plus `two_factor_secret`, `delivery_data`,
   `credential_notes`). `/api/orders` and `/api/orders/:id` already stripped
   these for managers (Reviewer A S2); the generic DB endpoint bypassed it.
   Fix: strip credential_username/password/notes, two_factor_secret,
   recovery_email, delivery_data for managers on every generic-endpoint
   response (GET/POST/PATCH/DELETE), and added notes/username/recovery to the
   strip set in both order endpoints (multi-unit deliveries write every extra
   account's login/password/2FA into credential_notes).
   Re-test: manager bulk read 80 rows, 0 with secrets; buyer vault and admin
   reads unchanged; manager internal-remarks PATCH still works, response clean.

2. **HIGH — Notification forgery.** A buyer's `PATCH /api/db/notifications`
   was unrestricted: they could rewrite title/message/link and reassign the
   row to any `user_id`, planting a fake store notification with a phishing
   link in another customer/admin's bell (proven buyer A → buyer B).
   Fix: non-admin notification PATCH is allowlisted to `is_read` only (the
   only write the UI makes). Re-test: forgery 403, mark-read 200.

3. **MEDIUM — No auth rate limiting.** 30 parallel wrong-password sign-ins
   all answered 401, no 429. The own auth service (aso-auth-svc, Better Auth)
   never set NODE_ENV=production, so Better Auth's limiter stayed off; and
   the app auth proxy forwarded no client IP, so every call shared 127.0.0.1.
   Fix: `rateLimit: { enabled: true, window: 60, max: 100, customRules:
   sign-in/sign-up 10/min, OTP send/reset 5/min }` in aso-auth-svc, and the
   auth proxy now forwards nginx's X-Real-IP as x-forwarded-for.
   Re-test (fixed IP): 10×401 then 429. Note: from the sandbox the burst did
   not trip it because sandbox egress IPs rotate — per-IP limiting is correct.

4. **LOW — Public file hosting via avatar upload.** A buyer could upload a
   text/PDF file with purpose `avatars` (world-readable) and host arbitrary
   content under the store domain. Fix: public purposes
   (avatars/profiles/branding) accept images only. Re-test: text 415, PNG 201.

5. **LOW — LIKE wildcard search.** `ilike.title=%` / `_` matched all 187
   products. Fix: wildcards stripped from the needle; an all-wildcard needle
   matches nothing. Re-test: `%`/`_` → 0 rows, `netflix` → 25 rows.

### Checked clean (no finding)
- Headers: CSP, X-Frame-Options DENY, HSTS, nosniff, Referrer/Permissions-Policy.
  No CORS reflection (preflight + evil Origin: no ACAO). `/.env`, `/.git`,
  `/.next/BUILD_ID` 404. Cron endpoint 401 unauthenticated.
- Unauthenticated: db/admin/me/wallet/orders all 401. Email-verification gate:
  unverified signup session destroyed at source (0 session rows).
- IDOR buyer B → A: order detail/invoice 403, db orders/wallets/profiles/
  notifications empty, confirm_receipt/review on A's order 403.
- Privilege escalation: buyer/manager self-promote via profile PATCH stripped;
  buyer+manager blocked (403) on settings, wallet-adjust, payments, reports,
  pulse, broadcast, coupons, inventory, email_outbox, audit_logs, messages
  (manager), product create; manager refund/complete 403; manager order PATCH
  money fields 403 (remarks only).
- Injection: ilike `' OR '1'='1`, DROP TABLE, `<script>` → 0 rows; unknown
  filter column → clean 400. Quantity -1/0/1.5/string clamped to 1 and charged
  exactly (wallet 50 → 8.15 after 5 orders, exact). Wallet claim negative/0/
  $999,999 → 422. Upload HTML/SVG-as-PNG 415 (magic bytes), oversized 413,
  anon 401, private upload IDOR 404. Message reply-forgery stripped.
  update-user email change refused; change-password wrong current refused;
  auth path traversal / admin endpoints 404. Signup `role:"admin"` ignored.
- Track endpoint: generic 404 for wrong code/email pair (rate limiter in
  code; could not trip it from rotating sandbox egress IPs — inconclusive,
  not a finding).

### Deploy
Code fixes in `src/app/api/db/[table]/route.ts`, `src/app/api/orders/route.ts`,
`src/app/api/orders/[id]/route.ts`, `src/app/api/upload/route.ts`,
`src/app/api/auth/[...path]/route.ts` + `/opt/aso-auth-svc/server.mjs`
(backup: server.mjs.bak-secwk-20261212; app file backups in
/opt/accountstoreone-backups/secwk-20261212/). tsc clean, build clean,
pm2 restart aso + aso-auth-svc, health 200, home/login/product 200.

### Manifest of anything that could not be deleted
Nothing. All test artefacts deleted and verified zero-residue (see baseline).
