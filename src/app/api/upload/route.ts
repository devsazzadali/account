// AccountStoreOne — file uploads (avatars, product images, message files).
// LOCAL STORAGE: files are written under public/uploads/<bucket>/ and served
// as static assets. This proves the full upload flow on the local server.
// ⚠️ PRODUCTION CHOICE (documented in COMPLETION_REPORT.md): Vercel's
// filesystem is ephemeral, so before/at launch this route should be swapped
// for Vercel Blob (same request/response contract).

import { getSessionContext, unauthorized } from "@/src/lib/auth-server";
import { writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";

const MAX_BYTES = 5 * 1024 * 1024;
const ALLOWED = new Set(["image/png", "image/jpeg", "image/webp", "image/gif", "application/pdf", "text/plain"]);

const EXT_BY_TYPE: Record<string, string> = {
  "image/png": ".png",
  "image/jpeg": ".jpg",
  "image/webp": ".webp",
  "image/gif": ".gif",
  "application/pdf": ".pdf",
  "text/plain": ".txt",
};

/** Magic-byte sniffing for the allowed types. Returns the real type or null. */
function sniffType(b: Buffer): string | null {
  if (b.length >= 4 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length >= 4 && b.toString("ascii", 0, 4) === "GIF8") return "image/gif";
  if (b.length >= 12 && b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP") return "image/webp";
  if (b.length >= 4 && b.toString("ascii", 0, 4) === "%PDF") return "application/pdf";
  // Plain text: printable/whitespace bytes only in the sampled head.
  const head = b.subarray(0, 512);
  if (head.length > 0 && head.every((c) => c === 9 || c === 10 || c === 13 || (c >= 32 && c < 127) || c >= 128)) return "text/plain";
  return null;
}

export async function POST(req: Request) {
  const ctx = await getSessionContext(req);
  if (!ctx) return unauthorized();
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  const bucket = String(form?.get("bucket") || "misc").replace(/[^a-z0-9_-]/gi, "").slice(0, 32) || "misc";
  if (!(file instanceof File)) return Response.json({ error: "No file provided" }, { status: 400 });
  if (file.size > MAX_BYTES) return Response.json({ error: "File is larger than 5 MB" }, { status: 413 });
  if (!ALLOWED.has(file.type)) return Response.json({ error: `File type ${file.type || "unknown"} is not allowed` }, { status: 415 });

  // Verify the CONTENT, not just the client-declared MIME type — a renamed
  // executable must not pass as an image. The saved extension comes from the
  // verified type, never from the uploaded filename.
  const bytes = Buffer.from(await file.arrayBuffer());
  const sniffed = sniffType(bytes);
  if (!sniffed || sniffed !== file.type) {
    return Response.json({ error: "File content does not match its declared type" }, { status: 415 });
  }
  const ext = EXT_BY_TYPE[sniffed];
  const name = `${Date.now()}-${crypto.randomBytes(6).toString("hex")}${ext}`;
  const dir = path.join(process.cwd(), "public", "uploads", bucket);
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, name), bytes);
  return Response.json({ url: `/uploads/${bucket}/${name}` }, { status: 201 });
}
