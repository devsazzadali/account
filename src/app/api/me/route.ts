// AccountStoreOne — current session endpoint.
// GET  /api/me → { user, profile } (profile row is created on first sight)
// PATCH /api/me → update own profile (username / full_name / avatar_url).
//                Role changes are admin-only and never accepted here.

import { getSessionContext, unauthorized, isUserBlocked } from "@/src/lib/auth-server";
import { prisma } from "@/src/lib/db";
import { serializeRow } from "@/src/lib/serialize";
import { serverError } from "@/src/lib/api-error";

async function GET_impl(req: Request) {
  const ctx = await getSessionContext(req);
  if (!ctx) return unauthorized();
  // Fix Round 7 (customer suspend): the buyer dashboard reads this
  // flag and replaces itself with a suspension notice; enforcement
  // proper lives server-side (orders + API writes reject regardless).
  const suspended =
    ctx.profile.role === "user" ? await isUserBlocked(ctx.user.id) : false;
  return Response.json({
    user: {
      id: ctx.user.id,
      email: ctx.user.email,
      name: ctx.user.name,
      email_confirmed_at: ctx.user.emailVerified ? new Date().toISOString() : null,
    },
    profile: {
      ...serializeRow(ctx.profile as unknown as Record<string, unknown>),
      suspended,
    },
  });
}

async function PATCH_impl(req: Request) {
  const ctx = await getSessionContext(req);
  if (!ctx) return unauthorized();
  // Reviewer A S4-13: a suspended account is read-only everywhere,
  // not just in the generic DB endpoint.
  if (ctx.profile.role === "user" && (await isUserBlocked(ctx.user.id))) {
    return Response.json({ error: "This account is suspended — profile changes are unavailable." }, { status: 403 });
  }
  const body = await req.json().catch(() => ({}));
  const data: Record<string, unknown> = {};
  if (typeof body.username === "string" && body.username.trim()) {
    const wanted = body.username.trim();
    // Username rules (WS6): 3–24 chars, letters/numbers/dot/underscore/
    // hyphen only — it is a public handle shown across the store.
    if (!/^[A-Za-z0-9_.-]{3,24}$/.test(wanted)) {
      return Response.json(
        { error: "Username must be 3–24 characters: letters, numbers, dots, underscores or hyphens" },
        { status: 422 },
      );
    }
    const clash = await prisma.profile.findUnique({ where: { username: wanted } });
    if (clash && clash.id !== ctx.user.id) {
      return Response.json({ error: "That username is taken" }, { status: 409 });
    }
    data.username = wanted;
  }
  const fullName = typeof body.full_name === "string" ? body.full_name : typeof body.fullName === "string" ? body.fullName : null;
  if (fullName !== null) {
    if (fullName.length > 80) {
      return Response.json({ error: "Name is too long (max 80 characters)" }, { status: 422 });
    }
    data.fullName = fullName;
  }
  const avatarUrl = typeof body.avatar_url === "string" ? body.avatar_url : typeof body.avatarUrl === "string" ? body.avatarUrl : null;
  if (avatarUrl !== null) {
    // Avatar renders as an <img> src everywhere — only app uploads or
    // http(s) URLs are acceptable, never script/data schemes, and the
    // value is length-capped (WS6).
    if (avatarUrl.length > 500 || !/^(\/api\/uploads\/|https?:\/\/)/.test(avatarUrl)) {
      return Response.json({ error: "Avatar must be an uploaded image or an http(s) image URL" }, { status: 422 });
    }
    data.avatarUrl = avatarUrl;
  }
  const updated = await prisma.profile.update({ where: { id: ctx.user.id }, data });
  return Response.json({ profile: serializeRow(updated as unknown as Record<string, unknown>) });
}

export async function GET(req: Request) {
  try { return await GET_impl(req); } catch (err) { return serverError("me:get", err); }
}
export async function PATCH(req: Request) {
  try { return await PATCH_impl(req); } catch (err) { return serverError("me:update", err); }
}
