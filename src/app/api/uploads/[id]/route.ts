// AccountStoreOne — serving for DB-backed uploads (FIX-3, 2026-12-05).
// GET /api/uploads/<id> streams the bytes stored by POST /api/upload.
//
// Access control by the upload's purpose (the "bucket" it was posted with):
//   avatars | profiles | branding → PUBLIC: avatars and store branding
//     render on public pages, so anyone may read them.
//   messages → the uploader, staff (admin/moderator), or a participant of
//     a support thread whose body references this file (the thread owner).
//   proofs   → the uploader, staff, or the buyer of the order the proof
//     is attached to (delivery_proofs.file_url).
//   misc / anything else → the uploader or staff only.
// Private files answer 404 to unauthorised readers so existence is not
// leaked; a missing session on a private file is also a 404 for the
// same reason (the public purposes above never need a session).
//
// FIX-7 (2026-12-05): the `bytes` column is NEVER read through the Prisma
// model — the PrismaNeon WebSocket adapter cannot serialize a typed Bytes
// value (Prisma P2010 "JS functions cannot be represented as a
// serde_json::Value"). Metadata comes from a `select` that excludes
// `bytes`; the payload is fetched separately via a raw query that returns
// it base64-encoded, sidestepping the Bytes type mapping entirely.

import { getSessionContext } from "@/src/lib/auth-server";
import { prisma } from "@/src/lib/db";

const PUBLIC_PURPOSES = new Set(["avatars", "profiles", "branding"]);

function notFound() {
  return new Response("Not found", { status: 404 });
}

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    if (!/^[0-9a-fA-F-]{36}$/.test(id)) return notFound();

    const upload = await prisma.upload.findUnique({
      where: { id },
      select: { id: true, ownerId: true, purpose: true, mime: true, size: true, createdAt: true },
    });
    if (!upload) return notFound();

    const isPublic = PUBLIC_PURPOSES.has(upload.purpose);
    if (!isPublic) {
      const ctx = await getSessionContext(req);
      if (!ctx) return notFound();
      const role = ctx.profile.role;
      const isStaff = role === "admin" || role === "moderator";
      let allowed = isStaff || upload.ownerId === ctx.user.id;

      if (!allowed && upload.purpose === "messages") {
        // Thread participant: the buyer who owns a support thread that
        // references this attachment URL in a message or a staff reply.
        const url = `/api/uploads/${upload.id}`;
        const thread = await prisma.message.findFirst({
          where: {
            userId: ctx.user.id,
            OR: [{ message: { contains: url } }, { reply: { contains: url } }],
          },
          select: { id: true },
        });
        allowed = !!thread;
      }

      if (!allowed && upload.purpose === "proofs") {
        // The buyer of the order this proof is attached to.
        const url = `/api/uploads/${upload.id}`;
        const proof = await prisma.deliveryProof.findFirst({
          where: { fileUrl: url },
          select: { order: { select: { userId: true } } },
        });
        allowed = proof?.order.userId === ctx.user.id;
      }

      if (!allowed) return notFound();
    }

    // Access checks passed — only now fetch the payload, via a raw query
    // that returns the bytes base64-encoded so the Bytes column never
    // passes through the Prisma model type mapping.
    const rows = await prisma.$queryRaw<{ b64: string }[]>`
      SELECT encode(bytes, 'base64') AS b64 FROM uploads WHERE id = ${id}
    `;
    if (!rows || rows.length === 0 || rows[0].b64 == null) return notFound();
    const body = Buffer.from(rows[0].b64, "base64");

    return new Response(new Uint8Array(body), {
      headers: {
        "Content-Type": upload.mime,
        "Content-Length": String(upload.size),
        // Public assets are immutable (ids are unique per upload); private
        // files must never sit in a shared cache.
        "Cache-Control": isPublic ? "public, max-age=31536000, immutable" : "private, no-store",
        "X-Content-Type-Options": "nosniff",
        // Uploads are never trusted HTML — force download semantics for
        // non-image types by keeping the sniffed mime only.
        "Content-Disposition": upload.mime.startsWith("image/") ? "inline" : "attachment",
      },
    });
  } catch (err) {
    console.error("[uploads] read failed:", err);
    return Response.json({ error: "Could not read this file" }, { status: 500 });
  }
}
