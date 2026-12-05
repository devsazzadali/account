#!/usr/bin/env node
/**
 * Cleanup for the ASO 1,000-order load test. Deletes EVERY artefact
 * keyed to the loadtest accounts and restores products + inventory
 * from the pre-test snapshot, then asserts every table count equals
 * the pre-test snapshot. Real data is never matched by these keys.
 */
import { neon } from "@neondatabase/serverless";
import { readFileSync, writeFileSync } from "node:fs";

const sql = neon(process.env.DATABASE_URL);
const D = "/tmp/aso_loadtest";
const pre = JSON.parse(readFileSync(`${D}/pre-state.json`, "utf8"));
const buyersFile = JSON.parse(readFileSync(`${D}/buyers.json`, "utf8"));
const adminFile = JSON.parse(readFileSync(`${D}/admin.json`, "utf8"));
const TEST_START = "2026-12-05T08:40:00Z";
const manifest = { deleted: {}, restored: {}, assertions: [] };
const note = (k, v) => { manifest.deleted[k] = v; console.log(`deleted ${k}: ${v}`); };
const assert = (name, ok, detail = "") => { manifest.assertions.push({ name, ok, detail }); console.log(`${ok ? "PASS" : "FAIL"} ${name} ${detail}`); };

// ── resolve my identities (file records ∪ live loadtest% sweep) ──────
const profRows = await sql.query(`select id, email from profiles where email like 'loadtest%@example.com'`);
const idSet = new Set([...buyersFile.map((b) => b.id), adminFile.id, ...profRows.map((r) => r.id)]);
const emailSet = new Set(profRows.map((r) => r.email));
emailSet.add(adminFile.email);
const myIds = [...idSet];
const myEmails = [...emailSet];
console.log(`test identities resolved: ${myIds.length} profiles, ${myEmails.length} emails`);
if (myIds.length < 100) throw new Error("identity resolution looks wrong — aborting");

// ── collect my order + claim ids and order codes ─────────────────────
const myOrders = await sql.query(`select id from orders where user_id = any($1)`, [myIds]);
const myOrderIds = myOrders.map((o) => o.id);
const codeSet = new Set(myOrderIds.map((id) => "AS-" + id.replace(/-/g, "").slice(0, 8).toUpperCase()));
const myClaims = await sql.query(`select id from payment_requests where user_id = any($1)`, [myIds]);
const myClaimIds = myClaims.map((c) => c.id);
console.log(`my orders: ${myOrderIds.length}, my claims: ${myClaimIds.length}, codes: ${codeSet.size}`);

// ── restore products from snapshot (stock/sold/variants/etc.) ────────
let restoredProducts = 0;
for (const p of pre.products) {
  const r = await sql.query(
    `update products set stock = $2, sold = $3, variants = $4::jsonb, is_active = $5, min_quantity = $6, listing_expires_at = $7 where id = $1`,
    [p.id, p.stock, p.sold, p.variants ? JSON.stringify(p.variants) : null, p.is_active, p.min_quantity, p.listing_expires_at]);
  restoredProducts++;
}
manifest.restored.products = restoredProducts;
console.log(`products restored from snapshot: ${restoredProducts}`);

// ── FK-safe deletes keyed to my identities ───────────────────────────
const del = async (label, query, params) => { const r = await sql.query(query, params); note(label, r.length !== undefined && Array.isArray(r) ? r.length : r); return r; };
await del("uploads", `delete from uploads where owner_id = any($1) returning id`, [myIds]);
await del("disputes(by user/order)", `delete from disputes where user_id = any($1) or order_id = any($2) returning id`, [myIds, myOrderIds]);
await del("reviews", `delete from reviews where user_id = any($1) returning id`, [myIds]);
await del("payment_requests", `delete from payment_requests where user_id = any($1) returning id`, [myIds]);
await del("notifications(own)", `delete from notifications where user_id = any($1) returning id`, [myIds]);
await del("messages", `delete from messages where user_id = any($1) returning id`, [myIds]);
await sql.query(`update inventory set order_id = null where order_id = any($1)`, [myOrderIds]);
await del("orders", `delete from orders where user_id = any($1) returning id`, [myIds]);
await del("wallets(+txns cascade)", `delete from wallets where user_id = any($1) returning id`, [myIds]);
await del("user_risk_profiles", `delete from user_risk_profiles where user_id = any($1) returning id`, [myIds]);

// ── cross-user sweeps: outbox + notifications referencing my artefacts
const outbox = await sql.query(`select id, to_email, subject, coalesce(text,'') tx from email_outbox where created_at >= $1`, [TEST_START]);
const outboxHit = outbox.filter((r) =>
  myEmails.includes(r.to_email) || /loadtest/i.test(r.subject + " " + r.tx) ||
  [...(r.subject + " " + r.tx).matchAll(/AS-[0-9A-F]{8}/g)].some((m) => codeSet.has(m[0])));
if (outboxHit.length) await sql.query(`delete from email_outbox where id = any($1)`, [outboxHit.map((r) => r.id)]);
note("email_outbox(sweep)", outboxHit.length);

const notif = await sql.query(`select id, title, coalesce(message,'') msg from notifications where created_at >= $1`, [TEST_START]);
const notifHit = notif.filter((r) =>
  /loadtest/i.test(r.title + " " + r.msg) ||
  [...(r.title + " " + r.msg).matchAll(/AS-[0-9A-F]{8}/g)].some((m) => codeSet.has(m[0])));
if (notifHit.length) await sql.query(`delete from notifications where id = any($1)`, [notifHit.map((r) => r.id)]);
note("notifications(sweep, other users)", notifHit.length);

// ── audit logs by my actors / about my artefacts ─────────────────────
const auditTargets = [...myOrderIds, ...myClaimIds];
await del("audit_logs", `delete from audit_logs where actor_id = any($1) or target_id = any($2) returning id`, [myIds, auditTargets]);

// ── profiles + neon_auth identities ──────────────────────────────────
await del("profiles", `delete from profiles where id = any($1) returning id`, [myIds]);
await del("neon_auth.session", `delete from neon_auth.session where "userId" = any($1) returning id`, [myIds]);
await del("neon_auth.account", `delete from neon_auth.account where "userId" = any($1) returning id`, [myIds]);
await del("neon_auth.member", `delete from neon_auth.member where "userId" = any($1) returning id`, [myIds]);
await del("neon_auth.verification", `delete from neon_auth.verification where identifier = any($1) returning id`, [myEmails]);
await del("neon_auth.user", `delete from neon_auth."user" where id = any($1) or email like 'loadtest%@example.com' returning id`, [myIds]);

// ── restore inventory rows from snapshot ─────────────────────────────
let restoredInv = 0;
for (const row of pre.inventorySnapshot) {
  await sql.query(
    `update inventory set status = $2, order_id = $3, assigned_at = $4, reserved_until = $5, reserved_by_session_id = $6 where id = $1`,
    [row.id, row.status, row.order_id, row.assigned_at, row.reserved_until, row.reserved_by_session_id]);
  restoredInv++;
}
manifest.restored.inventory = restoredInv;
console.log(`inventory rows restored: ${restoredInv}`);

// ── post-cleanup assertions vs pre-state ─────────────────────────────
for (const [table, expected] of Object.entries(pre.tableCounts)) {
  const [r] = await sql.query(`select count(*)::int c from ${table}`);
  assert(`table ${table} count restored`, r.c === expected, `${r.c} vs pre ${expected}`);
}
const [profCount] = await sql.query(`select count(*)::int c from profiles`);
assert("profiles back to pre-test count", profCount.c === pre.profiles, `${profCount.c} vs ${pre.profiles}`);
const [naCount] = await sql.query(`select count(*)::int c from neon_auth."user"`);
assert("neon_auth users back to pre-test count", naCount.c === pre.authUsers, `${naCount.c} vs ${pre.authUsers}`);
const [leftovers] = await sql.query(`select count(*)::int c from profiles where email like 'loadtest%@example.com'`);
assert("zero loadtest profiles remain", leftovers.c === 0, `${leftovers.c}`);
const [naLeft] = await sql.query(`select count(*)::int c from neon_auth."user" where email like 'loadtest%@example.com'`);
assert("zero loadtest auth users remain", naLeft.c === 0, `${naLeft.c}`);
// products fully restored?
const prodsNow = await sql.query(`select id, stock, sold from products`);
let prodMismatch = 0;
for (const p of pre.products) { const n = prodsNow.find((x) => x.id === p.id); if (!n || n.stock !== p.stock || n.sold !== p.sold) prodMismatch++; }
assert("all product stock/sold values restored", prodMismatch === 0 && prodsNow.length === pre.products.length, `${prodMismatch} mismatched`);
// inventory fully restored?
const invNow = await sql.query(`select id, status, order_id from inventory`);
let invMismatch = 0;
for (const p of pre.inventorySnapshot) { const n = invNow.find((x) => x.id === p.id); if (!n || n.status !== p.status || n.order_id !== p.order_id) invMismatch++; }
assert("all inventory rows restored", invMismatch === 0 && invNow.length === pre.inventorySnapshot.length, `${invMismatch} mismatched`);
// real wallets intact
const demo = await sql.query(`select p.email, w.balance::text bal from wallets w join profiles p on p.id = w.user_id where p.email like 'demo.buyer%' order by 1`);
assert("demo buyers' balances intact", JSON.stringify(demo.map((d) => Number(d.bal))) === JSON.stringify([27, 19.13, 67.55]), JSON.stringify(demo));

writeFileSync(`${D}/cleanup-manifest.json`, JSON.stringify(manifest, null, 1));
const ok = manifest.assertions.every((a) => a.ok);
console.log(`\nCLEANUP: ${manifest.assertions.filter((a) => a.ok).length}/${manifest.assertions.length} assertions passed`);
process.exit(ok ? 0 : 1);
