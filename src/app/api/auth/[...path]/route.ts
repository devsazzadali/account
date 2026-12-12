// AccountStoreOne — Neon Auth proxy.
// The browser talks to same-origin /api/auth/*; every call is forwarded to
// the branch's Managed Better Auth service (NEON_AUTH_BASE_URL). Session
// cookies set by Neon Auth are passed back to the browser (with any Domain
// attribute stripped so the cookie binds to this app's origin).

import { prisma } from "@/src/lib/db";

const AUTH_BASE = process.env.NEON_AUTH_BASE_URL;

/**
 * Destroy an auth session at the source, via two independent paths
 * (the email-verification gate's original approach): (1) the auth
 * service signs the session out when given its cookie; (2) the
 * session row is deleted directly (effective when the app DB is the
 * auth DB). Returns true when either path confirmed destruction.
 */
async function destroyAuthSession(opts: {
  cookieHeader?: string | null;
  token?: string | null;
  origin: string;
}): Promise<boolean> {
  let destroyed = false;
  if (opts.cookieHeader) {
    try {
      const signOut = await fetch(`${AUTH_BASE}/sign-out`, {
        method: "POST",
        headers: { cookie: opts.cookieHeader, origin: opts.origin },
        signal: AbortSignal.timeout(10_000),
      });
      if (signOut.ok) destroyed = true;
    } catch {
      // fall through to the row delete
    }
  }
  if (opts.token) {
    const deletedRows = await prisma
      .$executeRaw`DELETE FROM neon_auth.session WHERE token = ${String(opts.token)}`
      .catch(() => 0);
    if (deletedRows > 0) destroyed = true;
  }
  return destroyed;
}

/**
 * True when this auth user is a suspended CUSTOMER: profile role
 * "user" with user_risk_profiles.is_blocked set. Staff roles are
 * never "suspended customers" — admins cannot be suspended at all,
 * and a suspended manager is deactivated staff-side, not locked out
 * of sign-in. Fail-open: any lookup error reads as not suspended, so
 * a database hiccup can never lock anyone out of auth.
 */
async function isSuspendedCustomer(userId: string): Promise<boolean> {
  try {
    const profile = await prisma.profile.findUnique({
      where: { id: userId },
      select: { role: true },
    });
    if (!profile || profile.role !== "user") return false;
    const rp = await prisma.userRiskProfile.findUnique({
      where: { userId },
      select: { isBlocked: true },
    });
    return !!rp?.isBlocked;
  } catch {
    return false;
  }
}

async function proxy(req: Request, ctx: { params: Promise<{ path: string[] }> }) {
  if (!AUTH_BASE) {
    return Response.json({ error: "Auth is not configured (NEON_AUTH_BASE_URL missing)" }, { status: 500 });
  }
  const { path } = await ctx.params;
  // Path allowlist (WS1 finding): only the Better Auth subpaths this
  // app actually uses may be proxied — anything else the auth service
  // exposes under its base URL is not reachable through the app origin.
  const ALLOWED_AUTH_HEADS = new Set([
    "get-session", "sign-in", "sign-up", "sign-out", "change-password",
    "update-user", "send-verification-email", "request-password-reset",
    "reset-password", "verify-email", "callback", "email-otp",
  ]);
  if (!ALLOWED_AUTH_HEADS.has(path[0] || "")) {
    return Response.json({ error: "Not found" }, { status: 404 });
  }
  const url = new URL(req.url);
  const target = `${AUTH_BASE}/${path.join("/")}${url.search}`;

  const headers = new Headers();
  for (const name of ["content-type", "cookie", "origin", "user-agent", "accept"]) {
    const v = req.headers.get(name);
    if (v) headers.set(name, v);
  }
  // Security weekly 2026-12-12: the auth service rate-limits by IP,
  // but every proxied call arrived from 127.0.0.1, so one shared
  // bucket covered all customers (and the limiter was off entirely).
  // Forward the nginx-set X-Real-IP (not client-spoofable; the raw
  // X-Forwarded-For chain is) as the single forwarded-for value.
  const realIp = req.headers.get("x-real-ip");
  if (realIp) headers.set("x-forwarded-for", realIp);
  if (!headers.has("origin")) {
    headers.set("origin", url.origin);
  }

  // Bounded (WS3 R-10): every browser sign-in/sign-up flows through this
  // proxy; a hung auth upstream must not hang the invocation. 15s is
  // generous for auth cold starts.
  const init: RequestInit = { method: req.method, headers, redirect: "manual", signal: AbortSignal.timeout(15_000) };
  if (req.method !== "GET" && req.method !== "HEAD") {
    init.body = await req.arrayBuffer();
  }

  const upstream = await fetch(target, init);

  const resHeaders = new Headers();
  const contentType = upstream.headers.get("content-type");
  if (contentType) resHeaders.set("content-type", contentType);
  const location = upstream.headers.get("location");
  if (location) resHeaders.set("location", location);

  const setCookies = typeof upstream.headers.getSetCookie === "function" ? upstream.headers.getSetCookie() : [];
  for (const cookie of setCookies) {
    resHeaders.append("set-cookie", cookie.replace(/;\s*Domain=[^;]+/i, ""));
  }

  const body = await upstream.arrayBuffer();

  // ── Email-verification gate (WS5, 2026-12-05) ──────────────────────
  // Owner rule: no unverified email may hold a session. Neon Auth
  // issues a session at sign-up and at sign-in regardless of the
  // emailVerified flag, so the gate lives here, at the only door:
  //  • sign-in with an unverified address → the just-created session
  //    is destroyed and the caller gets a 403 EMAIL_NOT_VERIFIED with
  //    a human message (the sign-in screen offers the code form);
  //  • sign-up with an unverified address → the session is destroyed
  //    and its cookie stripped, but the 200 + user payload pass
  //    through, so the sign-up screen lands on its "verify your
  //    email" state (pendingVerification) instead of a fake success.
  // Accounts that existed before this gate was deployed were marked
  // verified in the auth store at deploy time (grandfathered) — this
  // check therefore only ever bites genuinely new, unverified
  // sign-ups. Social sign-in is exempt by construction: the provider
  // (Google) has already verified the address.
  //
  // Session destruction (problem hunt H2, 2026-12-09): the session
  // must die in the HOSTED Neon Auth store, not just in whichever
  // database the app happens to point at. The original implementation
  // deleted the session row through the app DB client — correct while
  // the app DB *was* the Neon DB (Vercel), silently a no-op once the
  // app runs against a different database (the XeonBD copy, whose
  // local neon_auth schema is only a snapshot) while real sessions
  // live in the hosted auth service. The gate now destroys the
  // session through the auth service itself (POST /sign-out carrying
  // the just-issued session cookie), which is database-independent,
  // and keeps the row delete as a belt-and-braces second path for
  // deployments where the app DB is the auth DB. A warning is logged
  // whenever NEITHER path can be confirmed, so a weakened gate is
  // never silent again.
  const gatePath = path.join("/");
  if (
    req.method === "POST" &&
    upstream.status === 200 &&
    (gatePath === "sign-in/email" || gatePath === "sign-up/email")
  ) {
    try {
      const parsed = JSON.parse(new TextDecoder().decode(body));
      if (parsed?.user && parsed.user.emailVerified === false) {
        // The cookie header is rebuilt from the upstream Set-Cookie
        // values (name=value pairs only), exactly the credential the
        // service just issued for this session.
        const cookieHeader = setCookies
          .map((c) => c.split(";")[0].trim())
          .filter(Boolean)
          .join("; ");
        const destroyed = await destroyAuthSession({
          cookieHeader,
          token: parsed.token,
          origin: url.origin,
        });
        if (!destroyed) {
          console.warn(
            `[auth-gate] could not confirm destruction of the unverified session for ${gatePath} (hosted sign-out failed, DB delete affected 0 rows) — cookie stripped, 403 still applied`,
          );
        }
        resHeaders.delete("set-cookie");
        if (gatePath === "sign-in/email") {
          return Response.json(
            {
              message:
                "Your email address is not verified yet. Enter the 6-digit code we sent to your inbox below, then sign in again.",
              code: "EMAIL_NOT_VERIFIED",
            },
            { status: 403 },
          );
        }
      }
      // ── Suspension gate (owner order, 2026-12-09) ────────────────
      // A suspended customer (profile role "user" +
      // user_risk_profiles.is_blocked) may not sign in at all: the
      // just-created session is destroyed exactly like the
      // unverified-email case above, and the caller gets a clear
      // ACCOUNT_SUSPENDED 403 — never a generic wrong-password error.
      // The check runs only AFTER the auth service accepted the
      // credentials, so the suspension is revealed solely to someone
      // who proved the password. Staff never land here:
      // isSuspendedCustomer is false for them by construction.
      if (
        gatePath === "sign-in/email" &&
        parsed?.user?.id &&
        (await isSuspendedCustomer(parsed.user.id))
      ) {
        const cookieHeader = setCookies
          .map((c) => c.split(";")[0].trim())
          .filter(Boolean)
          .join("; ");
        const destroyed = await destroyAuthSession({
          cookieHeader,
          token: parsed.token,
          origin: url.origin,
        });
        if (!destroyed) {
          console.warn(
            `[auth-gate] could not confirm destruction of the suspended session for sign-in/email (hosted sign-out failed, DB delete affected 0 rows) — cookie stripped, 403 still applied`,
          );
        }
        resHeaders.delete("set-cookie");
        return Response.json(
          {
            message:
              "This account has been suspended and cannot sign in. Please contact support.",
            code: "ACCOUNT_SUSPENDED",
          },
          { status: 403 },
        );
      }
    } catch {
      // Body was not JSON or the gate check failed — fall through and
      // return the upstream response untouched rather than break auth.
    }
  }

  // ── Suspension gate for live sessions (owner order, 2026-12-09) ──
  // The browser learns "signed in" from this get-session passthrough.
  // If the session belongs to a suspended customer, destroy it at the
  // source (the caller's own cookie drives the auth-service sign-out;
  // the session-row delete is the second path) and answer as
  // signed-out, so an account suspended mid-session drops to
  // signed-out on the browser's next poll instead of lingering until
  // expiry. App APIs are independently closed by auth-server's
  // fetchAuthUser check, so even a destruction failure cannot leak
  // access — this gate simply re-fires on the next poll.
  if (req.method === "GET" && gatePath === "get-session" && upstream.status === 200) {
    try {
      const parsed = JSON.parse(new TextDecoder().decode(body));
      if (parsed?.user?.id && (await isSuspendedCustomer(parsed.user.id))) {
        await destroyAuthSession({
          cookieHeader: req.headers.get("cookie"),
          token: parsed.session?.token,
          origin: url.origin,
        });
        return Response.json(null, { status: 200 });
      }
    } catch {
      // Body was not JSON or the gate check failed — fall through and
      // return the upstream response untouched rather than break auth.
    }
  }

  return new Response(body, { status: upstream.status, headers: resHeaders });
}

export const GET = proxy;
export const POST = proxy;
export const PUT = proxy;
export const PATCH = proxy;
export const DELETE = proxy;
