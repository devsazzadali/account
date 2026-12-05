// AccountStoreOne — announcement broadcast (Z2U alignment P4).
// Restores the legacy /api/broadcast capability on the new stack:
// POST { title, body } (admin) → an announcements row + one in-app
// notification per customer profile + one queued email per customer
// (sent only when the email provider is configured — see mailer).
// GET → recent announcements (admin).

import { after } from "next/server";
import { requireAdminStrict, isResponse } from "@/src/lib/auth-server";
import { prisma } from "@/src/lib/db";
import { queueEmail, flushEmailOutbox } from "@/src/lib/mailer";
import { serializeRows } from "@/src/lib/serialize";
import { serverError } from "@/src/lib/api-error";

async function GET_impl(req: Request) {
  const gate = await requireAdminStrict(req) // Manager scope: announcement broadcast is a full-admin surface (managers are order-scoped);
  if (isResponse(gate)) return gate;
  const rows = await prisma.announcement.findMany({ orderBy: { createdAt: "desc" }, take: 50 });
  return Response.json({ announcements: serializeRows(rows as unknown as Record<string, unknown>[]) });
}

async function POST_impl(req: Request) {
  const gate = await requireAdminStrict(req) // Manager scope: announcement broadcast is a full-admin surface (managers are order-scoped);
  if (isResponse(gate)) return gate;
  const body = await req.json().catch(() => ({}));
  const title = String(body.title || "").trim();
  const text = String(body.body || body.message || "").trim();
  if (title.length < 3 || text.length < 3) {
    return Response.json({ error: "An announcement needs a title and a message" }, { status: 422 });
  }
  // Upper bounds (WS1 finding): the body fans out into one notification
  // + one queued email per customer — it must stay a sane size.
  if (title.length > 200 || text.length > 5000) {
    return Response.json({ error: "Announcement is too long (title max 200 characters, message max 5,000)" }, { status: 422 });
  }

  const announcement = await prisma.announcement.create({
    data: { title, body: text, createdBy: gate.profile.username || gate.user.email },
  });

  const profiles = await prisma.profile.findMany({
    where: { role: "user" },
    select: { id: true, email: true },
    take: 2000,
  });

  await prisma.$transaction(async (tx) => {
    for (const p of profiles) {
      await tx.notification.create({
        data: { userId: p.id, title, message: text, type: "announcement" },
      });
      if (p.email) {
        await queueEmail(tx, p.email, title, `<p>${text.replace(/</g, "&lt;").replace(/\n/g, "<br/>")}</p>`, text);
      }
    }
  });
  after(() => flushEmailOutbox(100));

  return Response.json({ ok: true, announcement_id: announcement.id, recipients: profiles.length }, { status: 201 });
}

export async function GET(req: Request) {
  try { return await GET_impl(req); } catch (err) { return serverError("admin/broadcast:get", err); }
}
export async function POST(req: Request) {
  try { return await POST_impl(req); } catch (err) { return serverError("admin/broadcast:send", err); }
}
