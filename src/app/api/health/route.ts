// AccountStoreOne — health probe (WS3 R-3).
//
// Cheap external check that distinguishes "site up, DB down" from
// "site down". GET only, no auth (must be probe-able), and the body
// never carries secrets, env values, connection strings or error text:
// the real error is logged server-side only.

import { prisma } from "@/src/lib/db";

export const dynamic = "force-dynamic";

const DB_PING_TIMEOUT_MS = 3000;

export async function GET() {
  try {
    // Race the ping against a hard bound so a hung Neon cannot hang the
    // probe itself.
    await Promise.race([
      prisma.$queryRaw`SELECT 1`,
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error("db ping timeout")), DB_PING_TIMEOUT_MS),
      ),
    ]);
    return Response.json(
      { ok: true, db: "up", ts: new Date().toISOString() },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    console.error("[health] db ping failed:", err);
    return Response.json(
      { ok: false, db: "down" },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}
