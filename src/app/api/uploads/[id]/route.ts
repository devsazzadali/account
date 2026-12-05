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

import { getSessionContext } from "@/src/lib/auth-server";
import { prisma } from "@/src/lib/db";

const PUBLIC_PURPOSES = new Set(["avatars", "profiles", "branding"]);

function notFound() {
  return new Response("Not found", { status: 404 });
}

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-fA-F-]{36}$/.test(id)) return notFound();

  const upload = await prisma.upload.findUnique({ where: { id } });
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

  return new Response(new Uint8Array(upload.bytes), {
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
}
