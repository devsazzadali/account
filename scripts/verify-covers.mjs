#!/usr/bin/env node
/**
 * verify-covers.mjs — post-deploy product-cover asset check (FIX-3,
 * 2026-12-05, WS15-F17 / WS2-F1).
 *
 * The Dec-2025 image outage happened because cover binaries silently
 * failed to travel with a deployment and nothing checked afterwards.
 * This script closes that hole: it reads every distinct Product.image
 * from the database and HEADs each one against a base URL (the
 * production origin), then reports how many resolve and lists every
 * miss. Run it after EVERY deploy; a non-zero exit code means covers
 * are missing from the live deployment.
 *
 * Usage:
 *   node --env-file=.env.local scripts/verify-covers.mjs [baseUrl]
 *   DATABASE_URL=... node scripts/verify-covers.mjs https://www.accountstoreone.com
 *
 * - baseUrl defaults to https://www.accountstoreone.com
 * - DATABASE_URL comes from the environment only (no credentials here).
 * - Exit code: 0 = every cover resolves · 1 = at least one miss / error.
 */
import { neon } from "@neondatabase/serverless";

const base = (process.argv[2] || "https://www.accountstoreone.com").replace(/\/+$/, "");
const DB_URL = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
if (!DB_URL) {
  console.error("DATABASE_URL required (env only — try: node --env-file=.env.local scripts/verify-covers.mjs)");
  process.exit(1);
}

const sql = neon(DB_URL);
const rows = await sql.query(`SELECT DISTINCT image FROM products WHERE image IS NOT NULL AND image <> ''`);
const images = rows.map((r) => r.image);
console.log(`verify-covers: ${images.length} distinct Product.image values against ${base}`);

const missing = [];
let ok = 0;
let external = 0;
// Modest concurrency — this is a health check, not a load test.
const CONCURRENCY = 8;
for (let i = 0; i < images.length; i += CONCURRENCY) {
  const batch = images.slice(i, i + CONCURRENCY);
  await Promise.all(
    batch.map(async (image) => {
      if (/^https?:\/\//i.test(image)) {
        external++;
        return; // external URLs are not this deployment's responsibility
      }
      const url = `${base}/${image.replace(/^\//, "")}`;
      try {
        let res = await fetch(url, { method: "HEAD", redirect: "follow" });
        if (res.status === 405 || res.status === 501) {
          res = await fetch(url, { method: "GET", redirect: "follow" });
        }
        if (res.ok) ok++;
        else missing.push(`${image} → HTTP ${res.status}`);
      } catch (err) {
        missing.push(`${image} → ${err.message}`);
      }
    }),
  );
}

console.log(`OK: ${ok} · external (skipped): ${external} · MISSING: ${missing.length}`);
if (missing.length > 0) {
  console.log("Missing covers:");
  for (const m of missing) console.log(`  - ${m}`);
  process.exit(1);
}
console.log("All covers resolve.");
