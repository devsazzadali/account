import { NextResponse } from "next/server";
import covers from "../../../../lib/covers.json";

// ── Cover image server ─────────────────────────────────────────────
// The catalog cover files in public/covers/z2u/ were saved as
// base64 *text* (an import-pipeline artefact), and the push channel
// for this repo cannot carry binary files — so browsers received
// undecodable bytes with an image content-type and every product
// cover rendered broken (found in the WS4 audit, 2026-12-05:
// naturalWidth = 0 on a 200 image/webp response). The decoded bytes
// now live in src/lib/covers.json (name → base64) and this route
// serves the real image with immutable caching, so the CDN serves
// it once and forever. Product image fields point here
// (/api/cover/<file>) instead of the broken static path.

export const runtime = "nodejs";

const TYPES: Record<string, string> = {
  webp: "image/webp",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  svg: "image/svg+xml",
};

const MAP = covers as Record<string, string>;

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ name: string }> },
) {
  const { name } = await params;
  // The map lookup IS the allowlist: unknown/traversal names miss.
  const b64 = MAP[name];
  if (!b64) return new NextResponse("Not found", { status: 404 });
  const ext = name.split(".").pop()?.toLowerCase() || "";
  const bytes = Buffer.from(b64, "base64");
  return new NextResponse(new Uint8Array(bytes), {
    status: 200,
    headers: {
      "Content-Type": TYPES[ext] || "application/octet-stream",
      "Content-Length": String(bytes.length),
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  });
}
