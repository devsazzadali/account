# ASO Expert Playbook — 2026-12-05

Distilled from official docs + engineering sources for today's live-fix rounds. Each rule: **practice → why → ASO action → source**. Only rules that change execution are included.

---

## 1. Neon Auth / Better Auth (login, sessions, Google)

**1.1 Trusted domains are per-branch, exact-origin, and gate the `Origin` header — not just redirects.**
Why: an origin not on the production branch's list fails sign-in/sign-up with `INVALID_ORIGIN`, even if the same domain works on another branch; apex and `www` are separate entries.
ASO: the live failure was already proven NOT to be an origin problem (www + apex both accepted; owner's password was the cause). Rule going forward: before blaming auth config, reproduce with a known-good account on the production domain — if a test account signs in, the system is fine and the fault is account-specific. Never "fix" origins that aren't broken.
Source: https://neon.com/docs/auth/guides/configure-domains?a=71178add-2802-4679-9a72-6f8fb7204e96

**1.2 Neon Auth session cookies live on the Neon Auth domain, not the app domain.**
Why: the app server never sees those cookies directly; the client must call the Auth API with `credentials: 'include'`, or the app must proxy `/api/auth` through its own origin. A missing proxy/credentials flag = users look logged out with clean server logs.
ASO: if any "logged in but shows logged out" report appears, check this first (plus the header session-state lag already observed after signup) — verify the live build proxies auth or passes the token explicitly on every route, including `/admin`.
Sources: https://chanmeng.org/blog/neon-auth-flask-integration · https://www.buildwithmatija.com/blog/neon-managed-better-auth-nextjs-vercel

**1.3 Cookies are host-only by default; cross-subdomain sharing is opt-in and deliberate.**
Why: a cookie set without `Domain` goes only to the exact host; `SameSite=Strict` silently drops cookies on cross-site POST flows; `SameSite=None` requires `Secure`. Failures are silent — no server error.
ASO: keep the session on the single production host (www). Do NOT enable cross-subdomain cookies to "fix" a login issue — diagnose scope first (DevTools → Application → Cookies: empty/pinned Domain = host-only). Canonical host discipline: apex 307→www already does this; never let a second host serve the app.
Sources: https://better-auth.com/docs/concepts/cookies · https://byob.studio/blog/auth-session-traps-multi-domain-2026

**1.4 Google OAuth: callback is `{NEON_AUTH_BASE_URL}/callback/google`, and Neon-managed dev credentials are not a production identity.**
Why: the callback must use the branch's Auth base URL (not the app homepage); the app's post-login `callbackURL` origin must separately be trusted; production needs the store's own Google OAuth client + a published consent screen, or sign-in breaks/limits.
ASO: Google sign-in initiation is proven working. Remaining check: complete a full round trip (Google → callback → session → dashboard) with a real Google account, and confirm the provider uses ASO's own client credentials in the Neon console (owner-console item if not).
Source: https://alchemy.run/neon/guides/production-auth/

**1.5 Production auth email needs your own SMTP; Neon's shared sender is development-grade.**
Why: verification/reset deliverability fails silently on the shared service.
ASO: forgot-password was proven live (reset email reached the owner's Gmail). Keep as a regression check after any auth change: one real reset + one real verification per deploy.
Source: https://alchemy.run/neon/guides/production-auth/

**1.6 Admin work goes through a service pattern, never by weakening gates.**
Why: production guides proxy `/api/auth` while blocking admin endpoints from the public surface; role checks stay server-side.
ASO: manager role = order management only, money fields blocked in UI **and** API (403) — re-verify both layers after every auth/deploy change; a UI-only block is a finding.
Source: https://www.buildwithmatija.com/blog/neon-managed-better-auth-nextjs-vercel

---

## 2. Vercel Blob images — why ALL covers are broken, and the fix order

**Diagnose in this exact order — the status code names the disease:**

| Check | Result | Meaning → fix |
|---|---|---|
| `curl -I` one cover URL from the DB | **403 "Your store is blocked"** | Hobby quota exceeded (Simple Ops 10k/mo or Data Transfer 10 GB/mo). Hard, **account-wide** block; only Pro lifts it early; 30-day clock runs from the overage. |
| same | **404** | Wrong store/path — URL points at a different store than the file lives in. |
| same | **401/403 generic** | File is in the **private** store; public page can't read it without a token/signed URL. |
| same | **200** but `/_next/image?url=…` returns **400** | Blob host missing from `images.remotePatterns` in `next.config`. |
| direct 200, optimizer 200, still broken in browser | — | CSP `img-src` doesn't list the blob host. |

Sources: https://www.hontran.dev/blog/vercel-blob-limits-reached · https://nextjs.org/docs/messages/next-image-unconfigured-host · https://www.iloveblogs.blog/post/nextjs-image-hostname-not-configured-fix

**2.1 ASO's prime suspect is the two-store trap, then the quota block.**
Why: ASO has TWO stores — Private (default `BLOB` token) and Public (`STORE_` token); the SDK defaults to PRIVATE, so any upload path that doesn't pass the public store explicitly writes covers where the public site can't read them. Separately, this Vercel team was already paused once (402) — a Blob quota block is account-wide and would break every image at once, which matches the symptom exactly (ALL images, not some).
ASO action: (a) curl 3–5 cover URLs from the DB and read the codes before touching code; (b) audit every `put()` for covers to pass the PUBLIC store explicitly; covers live under `covers/z2u/` in the public store; (c) check Usage → Blob in the Vercel dashboard for a tripped meter — if tripped, no code fix exists, it's the Pro decision (owner).
Sources: https://www.hontran.dev/blog/vercel-blob-limits-reached · https://socialanimal.dev/blog/vercel-blob-guide-2026/

**2.2 Public vs private is a URL-shape contract.**
Why: public = `*.public.blob.vercel-storage.com`, anyone with the URL reads it, edge-cached; private = `*.private.blob.vercel-storage.com`, needs token or signed URL, not edge-cached by default.
ASO: catalog covers are marketing assets → public store, direct CDN URLs, long cache. Delivered account credentials must NEVER be blob files at all — they are DB data behind an authenticated route.
Source: https://socialanimal.dev/blog/vercel-blob-guide-2026/

**2.3 `put()` URLs are unpredicta
...[truncated 6712 chars]