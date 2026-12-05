// AccountStoreOne — email outbox inspector (admin). Shows whether
// transactional email is configured and the state of queued mail:
// pending = queued but no provider configured (or not yet flushed),
// sent / failed carry the provider outcome. Nothing is ever faked.

import { requireAdminStrict, isResponse } from "@/src/lib/auth-server";
import { prisma } from "@/src/lib/db";
import { getEmailConfig, flushEmailOutbox } from "@/src/lib/mailer";
import { serializeRows } from "@/src/lib/serialize";
import { serverError } from "@/src/lib/api-error";

async function GET_impl(req: Request) {
  const gate = await requireAdminStrict(req) // Manager scope: email outbox is a full-admin surface (managers are order-scoped);
  if (isResponse(gate)) return gate;
  const status = new URL(req.url).searchParams.get("status") || undefined;
  const rows = await prisma.emailOutbox.findMany({
    where: status ? { status } : {},
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  const [pending, sent, failed] = await Promise.all([
    prisma.emailOutbox.count({ where: { status: "pending" } }),
    prisma.emailOutbox.count({ where: { status: "sent" } }),
    prisma.emailOutbox.count({ where: { status: "failed" } }),
  ]);
  const cfg = await getEmailConfig();
  return Response.json({
    email_configured: cfg.configured,
    counts: { pending, sent, failed },
    emails: serializeRows(rows as unknown as Record<string, unknown>[]),
  });
}

/** POST → attempt to flush pending mail now (no-op when unconfigured). */
async function POST_impl(req: Request) {
  const gate = await requireAdminStrict(req) // Manager scope: email outbox is a full-admin surface (managers are order-scoped);
  if (isResponse(gate)) return gate;
  await flushEmailOutbox(100);
  const cfg = await getEmailConfig();
  return Response.json({ ok: true, email_configured: cfg.configured });
}

export async function GET(req: Request) {
  try { return await GET_impl(req); } catch (err) { return serverError("admin/outbox:get", err); }
}
export async function POST(req: Request) {
  try { return await POST_impl(req); } catch (err) { return serverError("admin/outbox:flush", err); }
}
