// AccountStoreOne — buyer self-service account deletion (Fix Round 7,
// item 9; auth-identity step added by FIX-4 for WS6-F2).
// POST /api/me/delete with { confirm: "DELETE", password?: string }.
//
// Semantics (exactly what happens, mirrored in the report):
//  • Refused while the wallet still holds money (409) or while any
//    order is not in a terminal state (409) — the buyer is told why.
//  • The Neon Auth identity itself is dealt with FIRST (WS6-F2: the
//    old flow deleted only the profile, so the same email + password
//    signed straight back in). In order:
//      1. Better Auth `POST /delete-user` on the Neon Auth service
//         with the caller's own session cookies (+ current password
//         when supplied). Probe 2026-12-05: the route EXISTS on Neon
//         (401 without a session, not a 404) — but whether Neon has
//         deleteUser ENABLED for end users can only be observed with
//         a real session, so success is not assumed.
//      2. Fallback when delete-user is unavailable: scramble —
//         `change-password` to a random UUID-pair password nobody
//         knows, with revokeOtherSessions. The old password stops
//         working immediately; the identity row survives on Neon but
//         is permanently unusable. A wrong current password aborts
//         the whole deletion (401) BEFORE anything is changed.
//      3. If neither is possible (e.g. a Google-only account with no
//         password): `revoke-sessions` kills every session and the
//         app-level block below keeps the account unusable in the
//         app; the residual (the Neon identity row itself can still
//         authenticate at the Neon layer) is documented in the FIX-4
//         report as a platform blocker for the PM.
//  • The PROFILE is anonymised in place: username → deleted_<id-prefix>,
//    full name → "Deleted user", email / bio / avatar cleared, premium
//    flag dropped. The row itself is KEPT because orders, wallet and
//    message rows reference it — deleting it would break the store's
//    records (and cascade-delete history the store must retain).
//  • Order rows are NOT touched: they carry their own order-time
//    snapshots (username / customer_email columns) which are the
//    store's sales records.
//  • The account is permanently blocked via
//    user_risk_profiles.is_blocked, and the personal notification feed
//    is wiped.
//  • Admin accounts cannot self-delete here.

import { randomUUID } from "crypto";
import { getSessionContext, unauthorized } from "@/src/lib/auth-server";
import { prisma } from "@/src/lib/db";

const TERMINAL = ["completed", "canceled", "cancelled", "refunded", "delivered"];
const AUTH_BASE = process.env.NEON_AUTH_BASE_URL;

type AuthIdentityOutcome = "deleted" | "locked" | "blocked-only";

/** One POST to the Neon Auth service with the caller's cookies. */
async function neonAuthPost(req: Request, path: string, body: Record<string, unknown>): Promise<Response | null> {
  if (!AUTH_BASE) return null;
  try {
    return await fetch(`${AUTH_BASE}/${path}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        cookie: req.headers.get("cookie") || "",
        origin: req.headers.get("origin") || new URL(req.url).origin,
      },
      body: JSON.stringify(body),
      cache: "no-store",
    });
  } catch {
    return null;
  }
}

/** True when the caller's session still resolves to a user on Neon
 *  Auth — used to verify a delete-user call actually removed the
 *  identity (Better Auth can answer 200 while only sending a
 *  delete-verification email, in which case the user still exists). */
async function sessionStillValid(req: Request): Promise<boolean> {
  if (!AUTH_BASE) return false;
  try {
    const res = await fetch(`${AUTH_BASE}/get-session`, {
      headers: { cookie: req.headers.get("cookie") || "" },
      cache: "no-store",
    });
    if (!res.ok) return false;
    const json: any = await res.json().catch(() => null);
    return !!json?.user?.id;
  } catch {
    return false;
  }
}

/** Whether the caller holds a password credential, asked of the auth
 *  service itself (GET /list-accounts). Returns null when the service
 *  cannot answer — the caller then falls back to the app-DB probe.
 *  (Problem hunt H2, 2026-12-09: the DB probe reads the neon_auth
 *  snapshot once the app runs against a different database, so it can
 *  miss a credential created after the snapshot; the hosted answer is
 *  deployment-independent.) */
async function hasCredentialAccountHosted(req: Request): Promise<boolean | null> {
  if (!AUTH_BASE) return null;
  try {
    const res = await fetch(`${AUTH_BASE}/list-accounts`, {
      headers: { cookie: req.headers.get("cookie") || "" },
      cache: "no-store",
    });
    if (!res.ok) return null;
    const json: any = await res.json().catch(() => null);
    if (!Array.isArray(json)) return null;
    return json.some((a: any) => a?.providerId === "credential");
  } catch {
    return null;
  }
}

export async function POST(req: Request) {
  const ctx = await getSessionContext(req);
  if (!ctx) return unauthorized();
  if (ctx.profile.role === "admin") {
    return Response.json({ error: "Admin accounts cannot be deleted from here." }, { status: 403 });
  }

  const body = await req.json().catch(() => ({}));
  if (body.confirm !== "DELETE") {
    return Response.json({ error: "Type DELETE to confirm account deletion." }, { status: 422 });
  }
  const currentPassword: string = typeof body.password === "string" ? body.password : "";
  // Reviewer A S4-9: deletion is irreversible — for an account that
  // HAS a password, a session alone is not enough: the current
  // password is mandatory and the verification below aborts untouched
  // when it is wrong. (A social-only account has no password to check;
  // the typed DELETE confirmation remains its gate.)
  if (!currentPassword) {
    // Ask the auth service first (deployment-independent); the raw
    // probe remains as the fallback for when it cannot answer.
    let hasCredential = await hasCredentialAccountHosted(req);
    if (hasCredential === null) {
      const cred = await prisma.$queryRaw<{ n: number }[]>`
        SELECT COUNT(*)::int AS n FROM neon_auth.account
        WHERE "userId" = ${ctx.user.id} AND "providerId" = 'credential' AND password IS NOT NULL`;
      hasCredential = (cred[0]?.n ?? 0) > 0;
    }
    if (hasCredential) {
      return Response.json(
        { error: "Enter your current password to delete your account." },
        { status: 422 },
      );
    }
  }

  const userId = ctx.user.id;

  const wallet = await prisma.wallet.findUnique({ where: { userId } });
  if (wallet && Number(wallet.balance) > 0) {
    return Response.json(
      { error: `Your wallet still holds $${Number(wallet.balance).toFixed(2)}. Please use the balance or contact support before deleting your account.` },
      { status: 409 },
    );
  }

  const orders = await prisma.order.findMany({ where: { userId }, select: { status: true } });
  const openOrders = orders.filter((o) => !TERMINAL.includes((o.status || "").toLowerCase())).length;
  if (openOrders > 0) {
    return Response.json(
      { error: `You still have ${openOrders} order(s) in progress. Account deletion is available once every order is completed, delivered or cancelled.` },
      { status: 409 },
    );
  }

  // ── Auth identity step (WS6-F2) — before any DB change, so a failed
  // password check aborts with the account fully intact.
  let authIdentity: AuthIdentityOutcome = "blocked-only";

  const deleteRes = await neonAuthPost(req, "delete-user", {
    ...(currentPassword ? { password: currentPassword } : {}),
    callbackURL: "/",
  });
  if (deleteRes?.ok && !(await sessionStillValid(req))) {
    authIdentity = "deleted";
  } else if (currentPassword) {
    // Fallback: permanently lock the identity by scrambling its
    // password to a random value nobody knows (and revoking every
    // other session in the same call).
    const scrambleRes = await neonAuthPost(req, "change-password", {
      currentPassword,
      newPassword: `${randomUUID()}-${randomUUID()}`,
      revokeOtherSessions: true,
    });
    if (scrambleRes?.ok) {
      authIdentity = "locked";
    } else {
      const scrambleJson: any = scrambleRes ? await scrambleRes.json().catch(() => ({})) : {};
      const code = scrambleJson?.code || "";
      const message = scrambleJson?.message || "";
      // A wrong current password must abort the deletion outright —
      // never half-delete on an unverified request.
      if (scrambleRes?.status === 401 || code === "INVALID_PASSWORD" || /invalid password/i.test(message)) {
        return Response.json(
          { error: "That current password is not correct, so your account was NOT deleted. Check it and try again." },
          { status: 401 },
        );
      }
      // Any other scramble failure (e.g. a social-only account with no
      // password credential): fall through to the strongest remaining
      // fallback — revoke every session + the app-level block below.
    }
  }

  if (authIdentity !== "deleted") {
    // Kill every live session for this identity (including this one;
    // the client signs out right after anyway). Best-effort.
    await neonAuthPost(req, "revoke-sessions", {}).catch(() => null);
  }

  const tombstone = `deleted_${userId.slice(0, 8)}`;
  await prisma.profile.update({
    where: { id: userId },
    data: {
      username: tombstone,
      fullName: "Deleted user",
      email: null,
      bio: null,
      avatarUrl: null,
      isPremium: false,
    },
  });
  await prisma.userRiskProfile.upsert({
    where: { userId },
    update: { isBlocked: true },
    create: { userId, isBlocked: true },
  });
  await prisma.notification.deleteMany({ where: { userId } });

  return Response.json({ ok: true, username: tombstone, authIdentity });
}
