#!/usr/bin/env node
/**
 * Cleanup part 2 for the ASO load test: finishes what part 1 started
 * (it stopped on user_risk_profiles' missing `id` column). Sweeps are
 * content-keyed to MY artefacts only — rows from parallel workstreams
 * (seca/secb) or real users never match these predicates.
 */
import { neon } from "@neondatabase/serverless";
import { readFileSync, writeFileSync } from "node:fs";

const sql = neon(process.env.DATABASE_URL);
const D = "/tmp/aso_loadtest";
const pre = JSON.parse(readFileSync(`${D}/pre-state.json`, "utf8"));
const buyersFile = JSON.parse(readFileSync(`${D}/buyers.json`, "utf8"));
const adminFile = JSON.parse(readFileSync(`${D}/admin.json`, "utf8"));
const records = JSON.parse(readFileSync(`${D}/records.json`, "utf8"));
const TEST_START = "2026-12-05T08:40:00Z";
const manifest = { deleted: {}, assertions: [], leftovers: [] };
const note = (k, v) => { manifest.deleted[k] = v; console.log(`deleted ${k}: ${v}`); };
const assert = (name, ok, detail = "") => { manifest.assertions.push({ name, ok, detail }); console.log(`${ok ? "PASS" : "FAIL"} ${name} ${detail}`); };

const profRows = await sql.query(`select id, email from profiles where email like 'loadtest%@example.com'`);
const myIds = [...new Set([...buyersFile.map((b) => b.id), adminFile.id, ...profRows.map((r) => r.id)])];
const myEmails = [...new Set([...profRows.map((r) => r.email), adminFile.email])];
const codeSet = new Set(records.filter((r) => r.orderId).map((r) => "AS-" + r.orderId.replace(/-/g, "").slice(0, 8).toUpperCase()));
codeSet.add("AS-BBD27D4E"); // lifecycle journey order (identified in admin alerts, buyer loadtestlc2)
const myOrderIds = records.filter((r) => r.orderId).map((r) => r.orderId);
console.log(`identities ${myIds.length}, codes ${codeSet.size}`);
const mine = (text) => /loadtest/i.test(text) || /LT1000/.test(text) ||
  [...text.matchAll(/AS-[0-9A-F]{8}/g)].some((m) => codeSet.has(m[0]));

// user_risk_profiles (PK is user_id)
const urp = await sql.query(`delete from user_risk_profiles where user_id = any($1) returning user_id`, [myIds]);
note("user_risk_profiles", urp.length);

// email_outbox sweep (window rows only; content/recipient keyed)
const outbox = await sql.query(`select id, to_email, subject, coalesce(text,'') tx from email_outbox where created_at >= $1`, [TEST_START]);
const outHit = outbox.filter((r) => myEmails.includes(r.to_email) || mine(r.subject + " " + r.tx));
if (outHit.length) await sql.query(`delete from email_outbox where id = any($1)`, [outHit.map((r) => r.id)]);
note("email_outbox(sweep)", outHit.length);
const outLeft = outbox.filter((r) => !outHit.includes(r));
for (const r of outLeft) manifest.leftovers.push({ table: "email_outbox", to: r.to_email, subject: r.subject });
console.log(`outbox leftovers (not mine): ${outLeft.length}`);

// notifications sweep (window rows, other users; own already deleted)
const notif = await sql.query(`select id, user_id, title, coalesce(message,'') msg from notifications where created_at >= $1`, [TEST_START]);
const notHit = notif.filter((r) => mine(r.title + " " + r.msg));
if (notHit.length) await sql.query(`delete from notifications where id = any($1)`, [notHit.map((r) => r.id)]);
note("notifications(sweep)", notHit.length);
const notLeft = notif.filter((r) => !notHit.includes(r));
for (const r of notLeft) manifest.leftovers.push({ table: "notifications", user: r.user_id, title: r.title, msg: r.msg.slice(0, 90) });
console.log(`notification leftovers (not mine): ${notLeft.length}`);

// audit logs: by my actors or about my orders
const aud = await sql.query(`delete from audit_logs where actor_id = any($1) or target_id = any($2) returning id`, [myIds, myOrderIds]);
note("audit_logs", aud.length);
const audLeft = await sql.query(`select id, actor_id, action, target_table, created_at from audit_logs where created_at >= $1 order by created_at`, [TEST_START]);
for (const r of audLeft) manifest.leftovers.push({ table: "audit_logs", ...r });
console.log(`audit leftovers in window: ${audLeft.length}`);

// profiles + neon_auth
const prof = await sql.query(`delete from profiles where id = any($1) returning id`, [myIds]);
note("profiles", prof.length);
const ses = await sql.query(`delete from neon_auth.session where "userId" = any($1) returning id`, [myIds]);
note("neon_auth.session", ses.length);
const acc = await sql.query(`delete from neon_auth.account where "userId" = any($1) returning id`, [myIds]);
note("neon_auth.account", acc.length);
const mem = await sql.query(`delete from neon_auth.member where "userId" = any($1) returning id`, [myIds]);
note("neon_auth.member", mem.length);
const ver = await sql.query(`delete from neon_auth.verification where identifier = any($1) returning id`, [myEmails]);
note("neon_auth.verification", ver.length);
const usr = await sql.query(`delete from neon_auth."user" where id = any($1) or email like 'loadtest%@example.com' returning id`, [myIds]);
note("neon_auth.user", usr.length);

// inventory restore from snapshot
let restoredInv = 0;
for (const row of pre.inventorySnapshot) {
  await sql.query(
    `update inventory set status = $2, order_id = $3, assigned_at = $4, reserved_until = $5, reserved_by_session_id = $6 where id = $1`,
    [row.id, row.status, row.order_id, row.assigned_at, row.reserved_until, row.reserved_by_session_id]);
  restoredInv++;
}
console.log(`inventory rows restored: ${restoredInv}`);

// ── assertions ────────────────────────────────────────────────────────
for (const [table, expected] of Object.entries(pre.tableCounts)) {
  const [r] = await sql.query(`select count(*)::int c from ${table}`);
  assert(`table ${table} count restored`, r.c === expected, `${r.c} vs pre ${expected}`);
}
const [pc] = await sql.query(`select count(*)::int c from profiles`);
assert("profiles == pre-test (10)", pc.c === pre.profiles, `${pc.c}`);
const [nc] = await sql.query(`select count(*)::int c from neon_auth."user"`);
assert("neon_auth users == pre-test (10)", nc.c === pre.authUsers, `${nc.c}`);
const [lo] = await sql.query(`select count(*)::int c from profiles where email like 'loadtest%@example.com'`);
assert("zero loadtest profiles remain", lo.c === 0, `${lo.c}`);
const [nlo] = await sql.query(`select count(*)::int c from neon_auth."user" where email like 'loadtest%@example.com'`);
assert("zero loadtest auth users remain", nlo.c === 0, `${nlo.c}`);
const prodsNow = await sql.query(`select id, stock, sold from products`);
let pm = 0;
for (const p of pre.products) { const n = prodsNow.find((x) => x.id === p.id); if (!n || n.stock !== p.stock || n.sold !== p.sold) pm++; }
assert("product stock/sold fully restored", pm === 0 && prodsNow.length === pre.products.length, `${pm} mismatched`);
const invNow = await sql.query(`select id, status, order_id from inventory`);
let im = 0;
for (const p of pre.inventorySnapshot) { const n = invNow.find((x) => x.id === p.id); if (!n || n.status !== p.status || n.order_id !== p.order_id) im++; }
assert("inventory fully restored", im === 0 && invNow.length === pre.inventorySnapshot.length, `${im} mismatched`);
const demo = await sql.query(`select p.email, w.balance::text bal from wallets w join profiles p on p.id = w.user_id where p.email like 'demo.buyer%' order by 1`);
assert("demo buyers' balances intact", JSON.stringify(demo.map((d) => Number(d.bal))) === JSON.stringify([27, 19.13, 67.55]), JSON.stringify(demo));

writeFileSync(`${D}/cleanup2-manifest.json`, JSON.stringify(manifest, null, 1));
console.log(`\nCLEANUP2: ${manifest.assertions.filter((a) => a.ok).length}/${manifest.assertions.length} assertions passed`);
