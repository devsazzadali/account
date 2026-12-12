// AccountStoreOne — file uploads (avatars, product images, message files).
// FIX-3 (2026-12-05, WS16-F1 / WS6-F13 / WS15-F16): storage is now the
// DATABASE (Prisma `Upload` model, bytes in Postgres), served by
// /api/uploads/[id]. The previous implementation wrote to
// public/uploads/ on the server filesystem — on Vercel that filesystem
// is ephemeral/read-only, so mkdir/writeFile threw and EVERY upload
// returned a bare 500 with an empty body (the designed validations were
// never even reached for real users). The request/response contract is
// unchanged: POST multipart { file, bucket? } → 201 { url }.
//
// The `bucket` form field is kept as the upload's PURPOSE and drives
// the serving route's access control:
//   avatars | profiles | branding → public read (they render publicly)
//   messages                      → uploader, thread participants, staff
//   proofs                        → uploader, the order's buyer, staff
//   anything else ("misc")        → uploader or staff only

import { getSessionContext, unauthorized } from "@/src/lib/auth-server";
import { prisma } from "@/src/lib/db";

const MAX_BYTES = 5 * 1024 * 1024;
const ALLOWED = new Set(["image/png", "image/jpeg", "image/webp", "image/gif", "application/pdf", "text/plain"]);

/** Magic-byte sniffing for the allowed types. Returns the real type or null. */
function sniffType(b: Buffer): string | null {
  if (b.length >= 4 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length >= 4 && b.toString("ascii", 0, 4) === "GIF8") return "image/gif";
  if (b.length >= 12 && b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP") return "image/webp";
  if (b.length >= 4 && b.toString("ascii", 0, 4) === "%PDF") return "application/pdf";
  // Plain text: the sampled head must decode as UTF-8 (fatal mode) and
  // carry no control bytes other than tab/LF/CR. (WS1 finding: the old
  // byte test accepted any byte >= 128, so crafted binary could pass
  // as text/plain.) A multi-byte character split at the sample edge is
  // retried with a shorter head before giving up.
  const head = b.subarray(0, 512);
  if (head.length > 0) {
    for (const len of [head.length, head.length - 3]) {
      if (len <= 0) break;
      try {
        const text = new TextDecoder("utf-8", { fatal: true }).decode(head.subarray(0, len));
        // eslint-disable-next-line no-control-regex
        if (!/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(text)) return "text/plain";
        break;
      } catch { /* not valid UTF-8 at this length — retry shorter */ }
    }
  }
  return null;
}

export async function POST(req: Request) {
  const ctx = await getSessionContext(req);
  if (!ctx) return unauthorized();
  try {
    const form = await req.formData().catch(() => null);
    const file = form?.get("file");
    // "bucket" is the historical field name; "purpose" is accepted too.
    const requestedPurpose =
      String(form?.get("purpose") || form?.get("bucket") || "misc").replace(/[^a-z0-9_-]/gi, "").slice(0, 32) || "misc";
    // Purpose is an access-control decision, not a client choice (WS1
    // finding): the serving route treats avatars/profiles/branding as
    // world-readable, so which purposes a caller may claim depends on
    // their role. Buyers get the private-by-default set; staff
    // additionally get the public storefront purposes. Anything else
    // falls back to "misc" (uploader/staff only) — a buyer can no
    // longer make a file public by naming a public purpose.
    const isStaff = ctx.profile.role === "admin" || ctx.profile.role === "moderator";
    const allowedPurposes = isStaff
      ? ["avatars", "profiles", "branding", "messages", "proofs", "misc"]
      : ["avatars", "messages", "proofs", "misc"];
    const purpose = allowedPurposes.includes(requestedPurpose) ? requestedPurpose : "misc";
    if (!(file instanceof File)) return Response.json({ error: "No file provided" }, { status: 400 });
    if (file.size > MAX_BYTES) return Response.json({ error: "File is larger than 5 MB" }, { status: 413 });
    if (!ALLOWED.has(file.type)) return Response.json({ error: `File type ${file.type || "unknown"} is not allowed` }, { status: 415 });

    // Verify the CONTENT, not just the client-declared MIME type — a renamed
    // executable must not pass as an image. The stored type comes from the
    // verified type, never from the uploaded filename.
    const bytes = Buffer.from(await file.arrayBuffer());
    const sniffed = sniffType(bytes);
    if (!sniffed || sniffed !== file.type) {
      return Response.json({ error: "File content does not match its declared type" }, { status: 415 });
    }
    // Security weekly 2026-12-12: public purposes (avatars/profiles/
    // branding) are world-readable — a buyer could host an arbitrary
    // public text/PDF file under the store domain by naming the
    // avatars purpose. Public purposes are images only; documents
    // belong in the private purposes (messages/proofs/misc).
    if (["avatars", "profiles", "branding"].includes(purpose) && !sniffed.startsWith("image/")) {
      return Response.json({ error: "Profile and branding uploads must be images" }, { status: 415 });
    }

    const upload = await prisma.upload.create({
      data: {
        ownerId: ctx.user.id,
        purpose,
        mime: sniffed,
        size: bytes.length,
        bytes,
      },
      select: { id: true },
    });
    return Response.json({ url: `/api/uploads/${upload.id}` }, { status: 201 });
  } catch (err) {
    // Never a bare 500 again: the client (and support) get a real message.
    console.error("upload failed", err);
    return Response.json({ error: "Upload failed on the server — please try again" }, { status: 500 });
  }
}
