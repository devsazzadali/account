#!/usr/bin/env node
/**
 * ASO 1,000-order load + management simulation (owner order 2026-12-05).
 * All business writes go through the REAL production HTTP APIs.
 * Direct DB use is limited to: throwaway-admin promotion, read-only
 * plan/verification queries. Artefacts are tagged loadtest*@example.com
 * / references prefixed LT1000- for exact cleanup.
 *
 *   node --env-file=.env.local scripts/loadtest-1000.mjs
 * Phases: admin → lifecycle sample → buyers+funding → volume → reviews.
 * State checkpoints land in /tmp/aso_loadtest/ as it goes.
 */
import { neon } from "@neondatabase/serverless";
import { writeFileSync, readFileSync, existsSync } from "node:fs";
import { randomUUID } from "node:crypto";

const BASE = "https://www.accountstoreone.com";
const sql = neon(process.env.DATABASE_URL);
const RUN = "lt1000";
const BUYER_PW = "LoadTest!2026dec";
const ADMIN_EMAIL = "loadtestadmin@example.com";
const N_BUYERS_TARGET = 100;
const STATE_DIR = "/tmp/aso_loadtest";
const now = () => new Date().toISOString();
const log = (...a) => console.log(now(), ...a);

// ─── deterministic RNG ────────────────────────────────────────────────
function mulberry32(seed) {
  return function () {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rng = mulberry32(20261205);

// ─── HTTP layer with latency tracking + retries ───────────────────────
const latencies = [];
const failures = [];
class Jar {
  constructor() { this.cookies = new Map(); }
  absorb(res) {
    const set = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
    for (const c of set) {
      const [pair] = c.split(";");
      const idx = pair.indexOf("=");
      if (idx > 0) this.cookies.set(pair.slice(0, idx).trim(), pair.slice(idx + 1).trim());
    }
  }
  header() { return [...this.cookies.entries()].map(([k, v]) => `${k}=${v}`).join("; "); }
}

let paceMs = 60;
async function pace() { if (paceMs > 0) await new Promise((r) => setTimeout(r, paceMs + Math.floor(Math.random() * 50))); }
function adaptPacing() {
  const recent = latencies.slice(-120).map((l) => l.ms).sort((a, b) => a - b);
  if (recent.length < 60) return;
  const p95 = recent[Math.floor(recent.length * 0.95)];
  paceMs = p95 > 6000 ? 600 : p95 > 3000 ? 300 : p95 > 1500 ? 120 : 60;
}

async function call(jar, method, path, body, extraHeaders = {}, tag = "") {
  await pace();
  let lastErr = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    const t0 = Date.now();
    try {
      const res = await fetch(`${BASE}${path}`, {
        method,
        headers: {
          ...(body ? { "Content-Type": "application/json" } : {}),
          ...(jar ? { Cookie: jar.header() } : {}),
          Origin: BASE,
          ...extraHeaders,
        },
        body: body ? JSON.stringify(body) : undefined,
        redirect: "manual",
      });
      const ms = Date.now() - t0;
      latencies.push({ path: tag || path.split("?")[0], ms, status: res.status });
      if (jar) jar.absorb(res);
      const text = await res.text();
      let json = null;
      try { json = JSON.parse(text); } catch { /* html */ }
      if ([502, 503, 504].includes(res.status) && attempt < 2) {
        await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
        continue;
      }
      adaptPacing();
      return { status: res.status, json, text, ms };
    } catch (e) {
      lastErr = e;
      await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
    }
  }
  failures.push({ path, method, error: String(lastErr), at: now() });
  return { status: 0, json: null, text: "", ms: 0 };
}

// ─── admin action serializer (single admin session) ───────────────────
let adminJar = null;
let adminChain = Promise.resolve();
function adminDo(fn) {
  const p = adminChain.then(fn, fn);
  adminChain = p.then(() => {}, () => {});
  return p;
}
const adminCall = (method, path, body, tag) => adminDo(() => call(adminJar, method, path, body, {}, tag));

// ─── auth helpers ─────────────────────────────────────────────────────
async function signUp(email, password, name) {
  const jar = new Jar();
  const r = await call(jar, "POST", "/api/auth/sign-up/email", { email, password, name }, {}, "auth/signup");
  return { jar, ...r };
}
async function signIn(jar, email, password) {
  return call(jar, "POST", "/api/auth/sign-in/email", { email, password }, {}, "auth/signin");
}
async function ensureProfile(jar) {
  let me = await call(jar, "GET", "/api/me", null, {}, "me");
  if (me.status === 401) return null;
  return me.json?.profile || null;
}

// ─── PHASE 0: throwaway admin ─────────────────────────────────────────
async function setupAdmin() {
  const { jar, status } = await signUp(ADMIN_EMAIL, BUYER_PW, "Load Test Admin");
  log("admin sign-up:", status);
  adminJar = jar;
  let profile = await ensureProfile(jar);
  if (!profile) { await signIn(jar, ADMIN_EMAIL, BUYER_PW); profile = await ensureProfile(jar); }
  if (!profile) throw new Error("admin profile not created");
  await sql.query(`update profiles set role = 'admin' where id = $1`, [profile.id]);
  const check = await call(jar, "GET", "/api/admin/payments?status=pending", null, {}, "admin/payments");
  log("admin gate check (payments queue):", check.status);
  if (check.status !== 200) throw new Error("admin promotion did not take effect");
  return { id: profile.id, email: ADMIN_EMAIL };
}

// ─── PHASE 1: account-lifecycle sample ────────────────────────────────
async function lifecycle(admin) {
  const results = [];
  const t = (name, ok, detail = "") => { results.push({ name, ok, detail }); log(`LIFECYCLE ${ok ? "PASS" : "FAIL"} ${name} ${detail}`); };

  // 1a. sign-up validation: invalid email
  const badEmail = await call(null, "POST", "/api/auth/sign-up/email", { email: "not-an-email", password: BUYER_PW, name: "Bad Email" }, {}, "auth/signup");
  t("signup rejects malformed email", badEmail.status >= 400 && badEmail.status < 500, `status ${badEmail.status}`);
  // 1b. weak password (too short)
  const weak = await call(null, "POST", "/api/auth/sign-up/email", { email: "loadtestweak@example.com", password: "Ab1!", name: "Weak Pw" }, {}, "auth/signup");
  t("signup rejects too-short password", weak.status >= 400 && weak.status < 500, `status ${weak.status}: ${(weak.json?.message || weak.text || "").slice(0, 100)}`);
  // 1c. valid sign-up (lifecycle account 1)
  const lc1Email = "loadtestlc1@example.com";
  const s1 = await signUp(lc1Email, BUYER_PW, "Lifecycle One");
  t("valid signup succeeds", s1.status === 200, `status ${s1.status}`);
  const lc1 = s1.jar;
  const p1 = await ensureProfile(lc1);
  t("first /api/me auto-creates profile (role user)", !!p1 && p1.role === "user", p1 ? `id ${p1.id}` : "no profile");
  // 1d. duplicate email
  const dup = await call(null, "POST", "/api/auth/sign-up/email", { email: lc1Email, password: BUYER_PW, name: "Duplicate" }, {}, "auth/signup");
  t("duplicate-email signup rejected", dup.status >= 400 && dup.status < 500, `status ${dup.status}: ${(dup.json?.message || "").slice(0, 80)}`);
  // 1e. wrong-password sign-in rejected; correct sign-in works (first login)
  const wrongJar = new Jar();
  const wrong = await signIn(wrongJar, lc1Email, "WrongPass!999");
  t("sign-in with wrong password rejected", wrong.status === 401 || wrong.status === 403, `status ${wrong.status}`);
  const freshJar = new Jar();
  const good = await signIn(freshJar, lc1Email, BUYER_PW);
  t("first login with correct password", good.status === 200, `status ${good.status}`);
  // 1f. profile edit: full_name + username; clash handling
  const edit = await call(freshJar, "PATCH", "/api/me", { full_name: "Lifecycle One Edited", username: "loadtestlc1" }, {}, "me/patch");
  t("profile edit (name + username)", edit.status === 200 && edit.json?.profile?.full_name === "Lifecycle One Edited", `status ${edit.status}`);
  const lc2Email = "loadtestlc2@example.com";
  const s2 = await signUp(lc2Email, BUYER_PW, "Lifecycle Two");
  const lc2 = s2.jar; await ensureProfile(lc2);
  const clash = await call(lc2, "PATCH", "/api/me", { username: "loadtestlc1" }, {}, "me/patch");
  t("username clash rejected 409", clash.status === 409, `status ${clash.status}`);
  // 1g. password change + old-session behaviour
  const sessA = new Jar(); await signIn(sessA, lc1Email, BUYER_PW);
  const sessB = new Jar(); await signIn(sessB, lc1Email, BUYER_PW);
  const badChange = await call(sessA, "POST", "/api/auth/change-password", { newPassword: "NewLoadTest!2027", currentPassword: "WrongPass!999", revokeOtherSessions: true }, {}, "auth/change-password");
  t("password change with wrong current password rejected", badChange.status >= 400 && badChange.status < 500, `status ${badChange.status}`);
  const change = await call(sessA, "POST", "/api/auth/change-password", { newPassword: "NewLoadTest!2027", currentPassword: BUYER_PW, revokeOtherSessions: true }, {}, "auth/change-password");
  t("password change with correct current password", change.status === 200, `status ${change.status}`);
  const bAfter = await call(sessB, "GET", "/api/me", null, {}, "me");
  t("other session revoked after password change", bAfter.status === 401, `status ${bAfter.status}`);
  const aAfter = await call(sessA, "GET", "/api/me", null, {}, "me");
  t("changing session survives", aAfter.status === 200, `status ${aAfter.status}`);
  const oldPwJar = new Jar();
  const oldPw = await signIn(oldPwJar, lc1Email, BUYER_PW);
  t("old password no longer signs in", oldPw.status === 401 || oldPw.status === 403, `status ${oldPw.status}`);
  const newPwJar = new Jar();
  const newPw = await signIn(newPwJar, lc1Email, "NewLoadTest!2027");
  t("new password signs in", newPw.status === 200, `status ${newPw.status}`);
  // 1h. complete ordering journey on lifecycle account 2 (browse → buy
  // now → claim-funded wallet → delivery → confirm → review).
  const home = await call(null, "GET", "/", null, {}, "page/home");
  t("browse: storefront home 200 with products", home.status === 200 && /\/product\/[0-9a-f-]{36}/.test(home.text || ""), `status ${home.status}`);
  const prodRows = await sql.query(`select id, title, price::float p from products where is_active and not use_inventory_stock and fulfilment_type = 'manual' and stock >= 10 order by price asc limit 1`);
  const journeyProduct = prodRows[0];
  const prodPage = await call(null, "GET", `/product/${journeyProduct.id}`, null, {}, "page/product");
  t("browse: product page 200", prodPage.status === 200, `status ${prodPage.status}`);
  // fund lc2 via the real claim chain
  const claimAmt = Math.ceil(journeyProduct.p + 0.5) + 5;
  const claim = await call(lc2, "POST", "/api/wallet", { method: "wise", amount: claimAmt, reference: `LT1000-LC2-CLAIM` }, {}, "wallet/claim");
  t("journey: top-up claim submitted", claim.status === 201, `status ${claim.status}`);
  const claimId = claim.json?.claim?.id;
  const appr = await adminCall("POST", "/api/admin/payments", { id: claimId, approve: true }, "admin/payments");
  t("journey: admin approves claim", appr.status === 200, `status ${appr.status}`);
  const wal = await call(lc2, "GET", "/api/wallet", null, {}, "wallet");
  t("journey: wallet credited exactly", Number(wal.json?.wallet?.balance) === claimAmt, `balance ${wal.json?.wallet?.balance}`);
  const ord = await call(lc2, "POST", "/api/orders", { product_id: journeyProduct.id, quantity: 1, customer_email: lc2Email, payWithWallet: true }, { "Idempotency-Key": randomUUID() }, "orders/create");
  const jOrder = ord.json?.order;
  t("journey: BUY NOW checkout pays from wallet", ord.status === 201 && jOrder?.payment_status === "paid", `status ${ord.status} ps=${jOrder?.payment_status}`);
  const del = await adminCall("POST", `/api/orders/${jOrder.id}`, { action: "deliver", credential_username: "lc-journey-user", credential_password: "lc-journey-pass" }, "orders/action");
  t("journey: admin delivers credentials", del.status === 200 && del.json?.order?.status === "Delivering", `status ${del.status}`);
  const conf = await call(lc2, "POST", `/api/orders/${jOrder.id}`, { action: "confirm_receipt" }, {}, "orders/action");
  t("journey: buyer confirms → Completed, escrow completed", conf.status === 200 && conf.json?.order?.status === "Completed" && conf.json?.order?.escrow_state === "completed", `status ${conf.status}`);
  const rev = await call(lc2, "POST", "/api/reviews", { order_id: jOrder.id, rating: 5, comment: "Lifecycle journey review — smooth end to end.", delivery_rating: 5, service_rating: 5 }, {}, "reviews");
  t("journey: review posted on completed order", rev.status === 201, `status ${rev.status}`);
  // sign-out invalidates the session
  await call(freshJar, "POST", "/api/auth/sign-out", {}, {}, "auth/signout");
  const afterOut = await call(freshJar, "GET", "/api/me", null, {}, "me");
  t("sign-out ends the session", afterOut.status === 401, `status ${afterOut.status}`);

  writeFileSync(`${STATE_DIR}/lifecycle-results.json`, JSON.stringify(results, null, 1));
  return results;
}

// ─── PHASE 2: buyers + funding ────────────────────────────────────────
async function setupBuyers(admin, plan) {
  const buyers = [];
  for (let i = 0; i < N_BUYERS_TARGET; i++) {
    const email = `loadtest${String(i + 1).padStart(3, "0")}@example.com`;
    let ok = false;
    for (let attempt = 0; attempt < 4 && !ok; attempt++) {
      const { jar, status } = await signUp(email, BUYER_PW, `Load Test ${i + 1}`);
      if (status === 200) {
        let profile = await ensureProfile(jar);
        if (!profile) { await signIn(jar, email, BUYER_PW); profile = await ensureProfile(jar); }
        if (profile) { buyers.push({ n: i + 1, email, jar, id: profile.id, username: profile.username }); ok = true; }
      }
      if (!ok) { log(`buyer ${email} signup attempt ${attempt + 1} failed, backing off`); await new Promise((r) => setTimeout(r, 5000 * (attempt + 1))); }
    }
    if (!ok) log(`buyer ${email} COULD NOT BE CREATED — continuing with fewer buyers`);
    if ((i + 1) % 20 === 0) log(`buyers created: ${buyers.length}/${i + 1}`);
  }
  // deal jobs round-robin across the buyers that actually exist, THEN
  // fund: one claim per buyer sized to their paid jobs + buffer.
  plan.forEach((j, k) => { j.buyerIdx = k % buyers.length; });
  const perBuyer = new Map();
  for (const job of plan) {
    if (job.paid) perBuyer.set(job.buyerIdx, (perBuyer.get(job.buyerIdx) || 0) + job.total);
  }
  const methods = ["bank-transfer-usd", "wise", "payoneer"];
  for (let bi = 0; bi < buyers.length; bi++) {
    const b = buyers[bi];
    const need = perBuyer.get(bi) || 0;
    const amount = Math.max(50, Math.ceil(need * 1.3 + 15));
    const claim = await call(b.jar, "POST", "/api/wallet", { method: methods[bi % 3], amount, reference: `LT1000-B${String(b.n).padStart(3, "0")}` }, {}, "wallet/claim");
    if (claim.status !== 201) { log(`claim failed for ${b.email}: ${claim.status} ${JSON.stringify(claim.json)?.slice(0, 160)}`); failures.push({ path: "wallet/claim", email: b.email, status: claim.status }); continue; }
    b.claimId = claim.json?.claim?.id;
    b.funded = amount;
  }
  // admin approves all claims in queue order
  let approved = 0;
  for (let round = 0; round < 10; round++) {
    const q = await adminCall("GET", "/api/admin/payments?status=pending", null, "admin/payments");
    const mine = (q.json?.payment_requests || []).filter((r) => String(r.trx_id || "").startsWith("LT1000-"));
    if (!mine.length) break;
    for (const row of mine) {
      const ap = await adminCall("POST", "/api/admin/payments", { id: row.id, approve: true }, "admin/payments");
      if (ap.status === 200) approved++;
      else failures.push({ path: "admin/approve", id: row.id, status: ap.status });
    }
  }
  log(`claims approved: ${approved}`);
  // verify a sample of balances
  for (const b of buyers.slice(0, 5)) {
    const w = await call(b.jar, "GET", "/api/wallet", null, {}, "wallet");
    log(`buyer ${b.email} balance after funding: ${w.json?.wallet?.balance} (claim ${b.funded})`);
  }
  return buyers;
}

// ─── PHASE 3: volume ──────────────────────────────────────────────────
function buildPlan(products, invProducts) {
  const buckets = [
    ["COMPLETED", 560], ["CANCELED_UNPAID", 150], ["REFUND_ADMIN", 30],
    ["DISPUTE_REFUND", 20], ["DISPUTE_REJECT", 20], ["DISPUTE_OPEN", 10],
    ["UNPAID_NEW", 100], ["PAID_PREPARING", 70], ["DELIVERING", 40],
  ];
  const slots = [];
  for (const [b, n] of buckets) for (let i = 0; i < n; i++) slots.push(b);
  // Fisher-Yates with seeded rng
  for (let i = slots.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [slots[i], slots[j]] = [slots[j], slots[i]]; }
  const pool = products; // sorted by price asc
  const pickProduct = () => pool[Math.floor(Math.pow(rng(), 1.6) * pool.length)];
  const priciest = pool[pool.length - 1];
  const jobs = slots.map((bucket, k) => {
    let product = pickProduct();
    let qty = 1;
    const r = rng();
    if (r >= 0.99) { product = priciest; qty = 2 + Math.floor(rng() * 3); }
    else if (r >= 0.97) qty = 5;
    else if (r >= 0.92) qty = 3;
    else if (r >= 0.80) qty = 2;
    const paid = !["CANCELED_UNPAID", "UNPAID_NEW"].includes(bucket);
    const total = Math.round((product.p * qty + 0.5) * 100) / 100;
    return { idx: k, bucket, productId: product.id, price: product.p, qty, paid, total, buyerIdx: -1 };
  });
  // two COMPLETED jobs become instant-inventory orders (qty 1)
  const completedIdx = jobs.map((j, i) => (j.bucket === "COMPLETED" ? i : -1)).filter((i) => i >= 0);
  invProducts.forEach((ip, k) => {
    const j = jobs[completedIdx[k * 7]];
    j.productId = ip.id; j.price = ip.p; j.qty = 1; j.total = Math.round((ip.p + 0.5) * 100) / 100; j.instant = true;
  });
  return jobs;
}

async function runJob(job, buyer) {
  const rec = { idx: job.idx, bucket: job.bucket, orderId: null, steps: [] };
  const body = { product_id: job.productId, quantity: job.qty, customer_email: buyer.email, ...(job.paid ? { payWithWallet: true } : {}) };
  const created = await call(buyer.jar, "POST", "/api/orders", body, { "Idempotency-Key": randomUUID() }, "orders/create");
  const order = created.json?.order;
  if (created.status !== 201 || !order?.id) {
    rec.error = `create ${created.status}: ${JSON.stringify(created.json)?.slice(0, 200)}`;
    failures.push({ path: "orders/create", job: job.idx, status: created.status, body: rec.error });
    return rec;
  }
  rec.orderId = order.id;
  rec.finalStatus = order.status;
  const act = (who, action, extra = {}) =>
    who === "admin"
      ? adminCall("POST", `/api/orders/${order.id}`, { action, ...extra }, "orders/action")
      : call(buyer.jar, "POST", `/api/orders/${order.id}`, { action, ...extra }, {}, "orders/action");
  const expect = async (name, promise, want) => {
    const r = await promise;
    rec.steps.push({ name, status: r.status, orderStatus: r.json?.order?.status });
    if (r.status !== 200) failures.push({ path: `orders/action:${name}`, job: job.idx, orderId: order.id, status: r.status, body: JSON.stringify(r.json)?.slice(0, 200) });
    if (want && r.json?.order?.status) rec.finalStatus = r.json.order.status;
    return r;
  };
  switch (job.bucket) {
    case "COMPLETED":
      if (!job.instant) await expect("deliver", act("admin", "deliver", { credential_username: `lt1000-u${job.idx}`, credential_password: `LTpw-${job.idx}` }), true);
      await expect("confirm_receipt", act("buyer", "confirm_receipt"), true);
      break;
    case "DELIVERING":
      await expect("deliver", act("admin", "deliver", { credential_username: `lt1000-u${job.idx}`, credential_password: `LTpw-${job.idx}` }), true);
      break;
    case "CANCELED_UNPAID":
      await expect("cancel", act("buyer", "cancel"), true);
      break;
    case "REFUND_ADMIN":
      await expect("refund", act("admin", "refund"), true);
      break;
    case "DISPUTE_REFUND":
    case "DISPUTE_REJECT":
    case "DISPUTE_OPEN":
      await expect("deliver", act("admin", "deliver", { credential_username: `lt1000-u${job.idx}`, credential_password: `LTpw-${job.idx}` }), true);
      await expect("dispute", act("buyer", "dispute", { reason: "Load test dispute — item not as described." }), true);
      if (job.bucket !== "DISPUTE_OPEN") {
        await expect("resolve_dispute", act("admin", "resolve_dispute", { resolution: job.bucket === "DISPUTE_REFUND" ? "refunded" : "rejected" }), true);
      }
      break;
    default:
      break; // UNPAID_NEW, PAID_PREPARING: no further action
  }
  return rec;
}

async function runVolume(buyers, jobs) {
  const byBuyer = buyers.map(() => []);
  for (const j of jobs) byBuyer[j.buyerIdx].push(j);
  const records = [];
  let done = 0;
  const health = async () => {
    const h = await call(null, "GET", "/", null, {}, "page/home");
    if (h.status !== 200 || h.ms > 6000) { log(`health degraded (status ${h.status}, ${h.ms}ms) — pausing 30s`); await new Promise((r) => setTimeout(r, 30000)); }
  };
  async function worker(bi) {
    for (const job of byBuyer[bi]) {
      const rec = await runJob(job, buyers[bi]);
      records.push(rec);
      done++;
      if (done % 100 === 0) { log(`volume progress: ${done}/1000 orders processed`); writeFileSync(`${STATE_DIR}/records.json`, JSON.stringify(records)); await health(); }
    }
  }
  const POOL = 6;
  let next = 0;
  async function lane() { while (next < buyers.length) { const bi = next++; await worker(bi); } }
  await Promise.all(Array.from({ length: POOL }, lane));
  writeFileSync(`${STATE_DIR}/records.json`, JSON.stringify(records));
  return records;
}

// ─── PHASE 4: reviews on a share of completed orders ──────────────────
const COMMENTS = [
  "Fast delivery, credentials worked first try.", "Smooth purchase, very happy with the service.",
  "Got my account within minutes. Recommended.", "Good value for the price, delivery was quick.",
  "Everything worked as described.", "Support was helpful when I had a question.",
  "Account details arrived fast and worked perfectly.", "Easy checkout and instant-feeling delivery.",
  "Solid service, will buy again.", "Took a little while but everything works.",
  "Great experience overall.", "Login details were correct and complete.",
  "Decent service, delivery could be faster.", "Very professional store, quick turnaround.",
  "Works exactly as promised.", "Happy with the purchase, no issues at all.",
];
async function runReviews(buyers, records) {
  const completed = records.filter((r) => r.finalStatus === "Completed" && r.orderId);
  const chosen = completed.filter((_, i) => i % 5 < 2); // ~40%
  let posted = 0;
  for (const rec of chosen) {
    const buyer = buyers[rec.buyerIdx];
    if (!buyer) continue;
    const rating = rng() < 0.6 ? 5 : rng() < 0.75 ? 4 : 3;
    const r = await call(buyer.jar, "POST", "/api/reviews", {
      order_id: rec.orderId, rating,
      comment: COMMENTS[Math.floor(rng() * COMMENTS.length)],
      delivery_rating: Math.min(5, rating + (rng() < 0.5 ? 0 : 1)),
      service_rating: rating,
    }, {}, "reviews");
    if (r.status === 201) posted++;
    else failures.push({ path: "reviews", orderId: rec.orderId, status: r.status, body: JSON.stringify(r.json)?.slice(0, 160) });
  }
  log(`reviews posted: ${posted}/${chosen.length}`);
  return posted;
}

// ─── main ─────────────────────────────────────────────────────────────
async function main() {
  const startedAt = Date.now();
  const admin = await setupAdmin();
  log("admin ready:", admin.id);
  const lifecycleResults = await lifecycle(admin);
  log(`lifecycle: ${lifecycleResults.filter((r) => r.ok).length}/${lifecycleResults.length} passed`);

  const prodRows = await sql.query(`select id, price::float p from products where is_active and not use_inventory_stock and fulfilment_type = 'manual' and stock >= 60 order by price asc`);
  const invRows = await sql.query(`select id, price::float p from products where use_inventory_stock and is_active order by id`);
  const jobs = buildPlan(prodRows, invRows.slice(0, 2));
  writeFileSync(`${STATE_DIR}/jobs-plan.json`, JSON.stringify(jobs.map(({ idx, bucket, productId, qty, total, paid, instant }) => ({ idx, bucket, productId, qty, total, paid, instant: !!instant }))));

  const buyers = await setupBuyers(admin, jobs);
  log(`buyers ready: ${buyers.length}`);
  // Safety top-up: if any buyer's balance is below their paid-job need
  // (e.g. a funding claim under-delivered), file one extra claim.
  const need = new Map();
  for (const j of jobs) if (j.paid) need.set(j.buyerIdx, (need.get(j.buyerIdx) || 0) + j.total);
  for (let bi = 0; bi < buyers.length; bi++) {
    const w = await call(buyers[bi].jar, "GET", "/api/wallet", null, {}, "wallet");
    const bal = Number(w.json?.wallet?.balance || 0);
    const short = Math.ceil((need.get(bi) || 0) * 1.05) - bal;
    if (short > 0) {
      const c = await call(buyers[bi].jar, "POST", "/api/wallet", { method: "wise", amount: short, reference: `LT1000-T${String(buyers[bi].n).padStart(3, "0")}` }, {}, "wallet/claim");
      if (c.status === 201) {
        await adminCall("POST", "/api/admin/payments", { id: c.json?.claim?.id, approve: true }, "admin/payments");
        log(`top-up claim for buyer ${buyers[bi].email}: +$${short} approved`);
      } else failures.push({ path: "wallet/topup2", email: buyers[bi].email, status: c.status });
    }
  }

  const records = await runVolume(buyers, jobs);
  // (jobs were dealt to buyers inside setupBuyers)
  // attach buyerIdx to records for reviews
  const jobByIdx = new Map(jobs.map((j) => [j.idx, j]));
  for (const r of records) { const j = jobByIdx.get(r.idx); if (j) { r.buyerIdx = j.buyerIdx; r.buyerEmail = buyers[j.buyerIdx]?.email; } }
  writeFileSync(`${STATE_DIR}/records.json`, JSON.stringify(records));
  const reviewsPosted = await runVolumeReviews(buyers, records);

  const byStatus = {};
  for (const r of records) byStatus[r.finalStatus || "ERROR"] = (byStatus[r.finalStatus || "ERROR"] || 0) + 1;
  const summary = {
    startedAt: new Date(startedAt).toISOString(), finishedAt: now(),
    durationMin: Math.round((Date.now() - startedAt) / 600) / 100,
    buyers: buyers.length, ordersProcessed: records.length,
    ordersCreated: records.filter((r) => r.orderId).length,
    byFinalStatus: byStatus, reviewsPosted,
    failuresCount: failures.length,
    latency: latencySummary(),
  };
  writeFileSync(`${STATE_DIR}/run-summary.json`, JSON.stringify(summary, null, 1));
  writeFileSync(`${STATE_DIR}/failures.json`, JSON.stringify(failures, null, 1));
  writeFileSync(`${STATE_DIR}/buyers.json`, JSON.stringify(buyers.map((b) => ({ n: b.n, email: b.email, id: b.id, username: b.username, funded: b.funded }))));
  writeFileSync(`${STATE_DIR}/admin.json`, JSON.stringify(admin));
  log("RUN SUMMARY:", JSON.stringify(summary));
}

function latencySummary() {
  const all = latencies.map((l) => l.ms).sort((a, b) => a - b);
  const pct = (p) => all.length ? all[Math.min(all.length - 1, Math.floor(all.length * p))] : 0;
  const groups = {};
  for (const l of latencies) { (groups[l.path] = groups[l.path] || []).push(l.ms); }
  const byPath = {};
  for (const [k, v] of Object.entries(groups)) {
    const s = [...v].sort((a, b) => a - b);
    byPath[k] = { n: s.length, p50: s[Math.floor(s.length * 0.5)], p95: s[Math.floor(s.length * 0.95)], max: s[s.length - 1] };
  }
  return { calls: all.length, p50: pct(0.5), p95: pct(0.95), p99: pct(0.99), max: all[all.length - 1] || 0, byPath };
}

async function runVolumeReviews(buyers, records) { return runReviews(buyers, records); }

main().catch((e) => { console.error("DRIVER ERROR:", e); process.exit(2); });
