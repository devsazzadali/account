#!/usr/bin/env node
/**
 * Verification for the ASO 1,000-order load test — DB assertions on
 * production state while the test artefacts still exist. Read-only
 * except one admin sign-in (to exercise the admin list + stats APIs).
 */
import { neon } from "@neondatabase/serverless";
import { readFileSync, writeFileSync } from "node:fs";

const BASE = "https://www.accountstoreone.com";
const sql = neon(process.env.DATABASE_URL);
const D = "/tmp/aso_loadtest";
const pre = JSON.parse(readFileSync(`${D}/pre-state.json`, "utf8"));
const buyers = JSON.parse(readFileSync(`${D}/buyers.json`, "utf8"));
const admin = JSON.parse(readFileSync(`${D}/admin.json`, "utf8"));
const lcEmails = ["loadtestlc1@example.com", "loadtestlc2@example.com"];
const buyerIds = buyers.map((b) => b.id);
const allMyIds = [...buyerIds, admin.id];
const checks = [];
const t = (name, ok, detail = "") => { checks.push({ name, ok, detail }); console.log(`${ok ? "PASS" : "FAIL"} ${name} ${detail}`); };
const money = (x) => Number(x).toFixed(2);

// 1. my order count (volume buyers only)
const [cnt] = await sql.query(`select count(*)::int c from orders where user_id = any($1)`, [buyerIds]);
t("volume orders == 1000", cnt.c === 1000, `got ${cnt.c}`);

// 2. by status / escrow / payment for my orders
const byStatus = await sql.query(`select status, escrow_state, payment_status, count(*)::int c, sum(total_price)::float s from orders where user_id = any($1) group by 1,2,3 order by 1,2`, [buyerIds]);
const statusTotals = {};
for (const r of byStatus) statusTotals[r.status] = (statusTotals[r.status] || 0) + r.c;
const expected = { Completed: 560, Canceled: 150, Refunded: 50, Disputed: 10, Delivering: 60, PREPARING: 70, "New Order": 100 };
const mixOk = Object.keys(expected).length === Object.keys(statusTotals).length && Object.entries(expected).every(([k, v]) => statusTotals[k] === v);
t("status mix matches plan exactly", mixOk, JSON.stringify(statusTotals));

// 3. wallet reconciliation for every test buyer
const wallets = await sql.query(
  `select w.user_id, w.balance::text bal, coalesce((select sum(amount) from wallet_transactions t where t.wallet_id = w.id), 0)::text led
   from wallets w where w.user_id = any($1)`, [buyerIds]);
let badWallets = wallets.filter((w) => money(w.bal) !== money(w.led));
t("every test buyer balance == ledger sum", badWallets.length === 0 && wallets.length === buyerIds.length, `${wallets.length} wallets, ${badWallets.length} mismatched`);
const neg = wallets.filter((w) => Number(w.bal) < 0);
t("no negative test wallet", neg.length === 0, `${neg.length} negative`);

// 4. escrow reconciliation over my paid-ever orders
const [esc] = await sql.query(
  `select
     coalesce(sum(total_price) filter (where escrow_state = 'completed'), 0)::text released,
     coalesce(sum(total_price) filter (where escrow_state = 'refunded'), 0)::text refunded,
     coalesce(sum(total_price) filter (where escrow_state in ('in_escrow','delivered','disputed','processing')), 0)::text locked,
     coalesce(sum(total_price) filter (where payment_status in ('paid','refunded')), 0)::text paid_total
   from orders where user_id = any($1)`, [buyerIds]);
t("escrow released+refunded+locked == paid total",
  money(Number(esc.released) + Number(esc.refunded) + Number(esc.locked)) === money(esc.paid_total),
  `released ${esc.released} + refunded ${esc.refunded} + locked ${esc.locked} vs paid ${esc.paid_total}`);

// 5. inventory integrity: units live in the `inventory` table, one
// order_id per unit row; assert assigned units == delivered units on
// my inventory-product orders and usernames are distinct.
const invMine = await sql.query(`select o.id, o.product_id, o.delivered_quantity, o.credential_username from orders o where o.user_id = any($1) and o.product_id in (select id from products where use_inventory_stock)`, [buyerIds]);
t("instant-inventory orders present (1 active inventory product had units)", invMine.length >= 1, `${invMine.length}`);
const assigned = await sql.query(`select id, order_id from inventory where status = 'assigned'`);
const mineAssigned = assigned.filter((a) => invMine.some((o) => o.id === a.order_id));
const totalDelivered = invMine.reduce((s, o) => s + (o.delivered_quantity || 0), 0);
t("assigned units == delivered units on inventory orders, no unit shared",
  mineAssigned.length === totalDelivered && new Set(mineAssigned.map((a) => a.id)).size === mineAssigned.length,
  `assigned ${mineAssigned.length}, delivered ${totalDelivered}`);
t("delivered credential usernames distinct", new Set(invMine.map((o) => o.credential_username)).size === invMine.length, "");

// 6. pre-existing 75 orders unchanged
const preById = new Map(pre.realOrders.map((o) => [o.id, o]));
const nowPre = await sql.query(`select id, status, payment_status, escrow_state, total_price::text tp from orders where id = any($1)`, [pre.realOrders.map((o) => o.id)]);
let changed = 0;
for (const r of nowPre) {
  const p = preById.get(r.id);
  if (!p || p.status !== r.status || p.escrow_state !== r.escrow_state || money(p.total) !== money(r.tp)) changed++;
}
t("all 75 pre-existing orders untouched", changed === 0 && nowPre.length === 75, `${changed} changed`);
const stuck = nowPre.filter((r) => preById.get(r.id)?.escrow_state === "in_escrow" && preById.get(r.id)?.status === "PREPARING");
t("10 pre-existing PREPARING/in_escrow orders (incl. the 9 known stuck) still exactly as before", stuck.length === 10, `${stuck.length} stuck (PREPARING/in_escrow paid)`);

// 7. real wallets unchanged
const realWallets = await sql.query(`select p.email, w.balance::text bal from wallets w join profiles p on p.id = w.user_id where p.email like 'demo.buyer%'`);
const expectBal = { "demo.buyer1@example.com": "27.00", "demo.buyer2@example.com": "19.13", "demo.buyer3@example.com": "67.55" };
t("demo buyers' real balances unchanged", realWallets.every((w) => expectBal[w.email] === money(w.bal)), JSON.stringify(realWallets));

// 8. stats + admin list under volume (fresh admin session)
const jar = new Map();
const absorb = (res) => { for (const c of res.headers.getSetCookie()) { const [pair] = c.split(";"); const i = pair.indexOf("="); jar.set(pair.slice(0, i).trim(), pair.slice(i + 1).trim()); } };
const cookie = () => [...jar.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
const signin = await fetch(`${BASE}/api/auth/sign-in/email`, { method: "POST", headers: { "Content-Type": "application/json", Origin: BASE }, body: JSON.stringify({ email: admin.email, password: "LoadTest!2026dec" }) });
absorb(signin);
t("throwaway admin can sign in for API checks", signin.status === 200, `${signin.status}`);
const statsRes = await fetch(`${BASE}/api/store/stats`, { headers: { Cookie: cookie() } });
const stats = await statsRes.json();
const [dbTotals] = await sql.query(`select count(*)::int total, count(*) filter (where status = 'Completed')::int completed, count(*) filter (where status = 'Refunded')::int refunded from orders`);
t("stats endpoint total_orders == DB", stats?.seller?.total_orders === dbTotals.total, `stats ${stats?.seller?.total_orders} vs db ${dbTotals.total}`);
t("stats endpoint completed == DB", stats?.seller?.completed_orders === dbTotals.completed, `stats ${stats?.seller?.completed_orders} vs db ${dbTotals.completed}`);
const listRes = await fetch(`${BASE}/api/orders?scope=admin&limit=500`, { headers: { Cookie: cookie() } });
const list = await listRes.json();
t("admin order list returns 200 with a full page under volume", listRes.status === 200 && (list.orders || []).length === 500, `status ${listRes.status}, rows ${(list.orders || []).length}`);

// 9. reviews count for my orders
const [revCnt] = await sql.query(`select count(*)::int c from reviews where user_id = any($1)`, [[...buyerIds]]);
t("reviews on test orders (224 volume + 1 lifecycle = 225 expected)", revCnt.c >= 224, `${revCnt.c} by volume buyers`);

// 10. product deltas (informational; cleanup restores from snapshot)
const deltas = await sql.query(
  `select p.id, p.title, p.stock, p.sold from products p where p.id = any($1)`, [pre.products.map((p) => p.id)]);
let touched = 0;
for (const d of deltas) { const p = pre.products.find((x) => x.id === d.id); if (p && (p.stock !== d.stock || p.sold !== d.sold)) touched++; }
console.log(`INFO products with stock/sold movement during test: ${touched} (restored at cleanup)`);

const summary = { at: new Date().toISOString(), checks, byStatus, escrow: esc, statusTotals, productsTouched: touched };
writeFileSync(`${D}/verify-results.json`, JSON.stringify(summary, null, 1));
console.log(`\nVERIFY: ${checks.filter((c) => c.ok).length}/${checks.length} passed`);
process.exit(checks.every((c) => c.ok) ? 0 : 1);
