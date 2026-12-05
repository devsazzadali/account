#!/usr/bin/env node
// ASO load test — pre-test state probe. Read-only.
import { neon } from "@neondatabase/serverless";
import { writeFileSync } from "node:fs";
const sql = neon(process.env.DATABASE_URL);
const out = {};
const tables = ["profiles","products","categories","inventory","orders","order_events","delivery_proofs","disputes","payment_requests","messages","notifications","reviews","email_outbox","announcements","audit_logs","user_risk_profiles","wallet_transactions","wallets","coupons","uploads","store_settings"];
out.tableCounts = {};
for (const t of tables) { const r = await sql.query(`select count(*)::int c from ${t}`); out.tableCounts[t] = r[0].c; }
const au = await sql.query(`select count(*)::int c from neon_auth."user"`); out.authUsers = au[0].c;
out.profiles = await sql.query(`select id, email, role, username from profiles order by email`);
out.authUserList = await sql.query(`select id::text id, email from neon_auth."user" order by email`);
out.ordersByStatus = await sql.query(`select status, payment_status, escrow_state, count(*)::int c, coalesce(sum(total_price),0)::float total from orders group by 1,2,3 order by 1,2,3`);
out.realOrders = await sql.query(`select id, user_id, status, payment_status, escrow_state, total_price::float total, created_at from orders order by created_at`);
out.products = await sql.query(`select id, title, price::float price, stock, sold, category, is_active, min_quantity, use_inventory_stock, fulfilment_type, variants::text variants, listing_expires_at from products order by title`);
out.inventoryByProduct = await sql.query(`select product_id, status, count(*)::int c from inventory group by 1,2 order by 1,2`);
out.inventorySnapshot = await sql.query(`select id, product_id, status, order_id, assigned_at, reserved_until, reserved_by_session_id from inventory order by id`);
out.wallets = await sql.query(`select w.id, w.user_id, w.balance::float balance, p.email from wallets w left join profiles p on p.id = w.user_id order by p.email`);
out.settings = await sql.query(`select key, left(value, 200) v from store_settings order by key`);
writeFileSync("/tmp/aso_loadtest/pre-state.json", JSON.stringify(out, null, 1));
console.log("tableCounts:", JSON.stringify(out.tableCounts));
console.log("authUsers:", out.authUsers);
console.log("profiles:", out.profiles.map(p => `${p.email}(${p.role})`).join(", "));
console.log("ordersByStatus:", JSON.stringify(out.ordersByStatus));
console.log("realOrders:", out.realOrders.length);
console.log("products:", out.products.length, "active:", out.products.filter(p=>p.is_active).length);
console.log("inventory rows:", out.inventorySnapshot.length);
console.log("wallets:", JSON.stringify(out.wallets));
