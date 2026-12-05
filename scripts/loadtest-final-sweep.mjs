import { neon } from "@neondatabase/serverless";
const sql = neon(process.env.DATABASE_URL);
const checks = [
  ["orders with loadtest customer_email", `select count(*)::int c from orders where customer_email like 'loadtest%'`],
  ["orders by deleted test user ids (username match)", `select count(*)::int c from orders where username like 'loadtest%'`],
  ["reviews mentioning loadtest", `select count(*)::int c from reviews where comment ilike '%loadtest%'`],
  ["notifications mentioning loadtest/LT1000", `select count(*)::int c from notifications where title ilike '%loadtest%' or message ilike '%loadtest%' or message ilike '%LT1000%'`],
  ["email_outbox mentioning loadtest/LT1000", `select count(*)::int c from email_outbox where to_email like 'loadtest%' or subject ilike '%loadtest%' or coalesce(text,'') ilike '%loadtest%' or coalesce(text,'') ilike '%LT1000%'`],
  ["payment_requests with LT1000 reference", `select count(*)::int c from payment_requests where trx_id like 'LT1000%'`],
  ["audit_logs by loadtest actors (gone)", `select count(*)::int c from audit_logs where actor_id in (select id from profiles where email like 'loadtest%')`],
  ["wallets of loadtest users", `select count(*)::int c from wallets where user_id in (select id from profiles where email like 'loadtest%')`],
];
let allZero = true;
for (const [name, q] of checks) {
  const [r] = await sql.query(q);
  console.log(`${r.c === 0 ? "ZERO" : "FOUND " + r.c} — ${name}`);
  if (r.c !== 0) allZero = false;
}
console.log(allZero ? "FINAL SWEEP: no loadtest artefact remains anywhere" : "FINAL SWEEP: leftovers found!");
