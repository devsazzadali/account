// AccountStoreOne — Prisma client (Neon serverless adapter).
// Uses @prisma/adapter-neon over the pooled DATABASE_URL so the same client
// works on Vercel serverless and in restricted-egress environments.
// Singleton via globalThis to survive Next.js dev HMR.
import { PrismaClient, Prisma } from "@prisma/client";
import { PrismaNeon } from "@prisma/adapter-neon";
import { neonConfig } from "@neondatabase/serverless";
import ws from "ws";

neonConfig.webSocketConstructor = ws;

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  console.error(
    "CRITICAL ERROR: DATABASE_URL is missing — Prisma cannot reach Neon. " +
      "Run `neon deploy` / check .env.local.",
  );
}

// Bounded waits (WS3 R-9): without explicit timeouts a plain query against
// a cold/throttled/half-open Neon endpoint hangs until the platform kills
// the invocation. Append conservative bounds unless the operator already
// set them in the connection string — never override operator values.
function withBoundedTimeouts(raw: string): string {
  if (!raw) return raw;
  try {
    const url = new URL(raw);
    if (!url.searchParams.has("connect_timeout")) url.searchParams.set("connect_timeout", "10");
    if (!url.searchParams.has("pool_timeout")) url.searchParams.set("pool_timeout", "20");
    if (!url.searchParams.has("statement_timeout")) url.searchParams.set("statement_timeout", "30000");
    return url.toString();
  } catch {
    return raw; // unparseable URL — leave untouched; Prisma will surface it
  }
}

const adapter = new PrismaNeon({ connectionString: withBoundedTimeouts(connectionString ?? "") });

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    adapter,
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}

/**
 * Interactive transaction with a window sized for the Neon serverless
 * adapter. Prisma's defaults (maxWait 2s / timeout 5s) are too tight for
 * multi-write order transactions over a WebSocket pool: under load the
 * transaction handle expires mid-flight ("Transaction not found …
 * obtained before disconnecting") and the whole write 500s — observed
 * in QA rounds 10–11 on the exact-stock order path after passing nine
 * rounds. Same semantics, wider window.
 */
export function withTx<T>(
  fn: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  return prisma.$transaction(fn, { maxWait: 10_000, timeout: 20_000 });
}
