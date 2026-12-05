// AccountStoreOne — Neon Auth proxy.
// The browser talks to same-origin /api/auth/*; every call is forwarded to
// the branch's Managed Better Auth service (NEON_AUTH_BASE_URL). Session
// cookies set by Neon Auth are passed back to the browser (with any Domain
// attribute stripped so the cookie binds to this app's origin).

import { prisma } from "@/src/lib/db";

const AUTH_BASE = process.env.NEON_AUTH_BASE_URL;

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
  const gatePath = path.join("/");
  if (
    req.method === "POST" &&
    upstream.status === 200 &&
    (gatePath === "sign-in/email" || gatePath === "sign-up/email")
  ) {
    try {
      const parsed = JSON.parse(new TextDecoder().decode(body));
      if (parsed?.user && parsed.user.emailVerified === false) {
        if (parsed.token) {
          await prisma
            .$executeRaw`DELETE FROM neon_auth.session WHERE token = ${String(parsed.token)}`
            .catch(() => 0);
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
