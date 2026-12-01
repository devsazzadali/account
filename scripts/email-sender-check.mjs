#!/usr/bin/env node
/**
 * AccountStoreOne — sender behaviour check against the local Resend
 * STUB (scripts/email-stub-server.mjs). The app server under test must
 * have been started with:
 *   RESEND_API_KEY=stub-key  RESEND_FROM="Stub Store <stub@stub.test>"
 *   RESEND_API_BASE_URL=http://127.0.0.1:4199  EMAIL_RETRY_BASE_MS=400
 *
 * Asserts: (1) queued rows are marked SENT only on stub 2xx, with the
 * payload carrying from/to/subject/html/text and the AS order number;
 * (2) a failing recipient retries with backoff (attempts 1 → 2) and is
 * marked FAILED with the provider error once the budget (3) is spent;
 * (3) the outbox API reports email_configured=true in this phase.
 *
 *   node scripts/email-sender-check.mjs
 */
import fs from "node:fs";

const BASE = process.env.E2E_BASE || "http://localhost:3100";
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || "admin-e2e@example.com";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "E2eAdmin!234";
const STUB_LOG = process.env.STUB_LOG || "/tmp/stub-requests.jsonl";
const uniq = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;

const results = [];
function step(name, ok, detail = "") {
  results.push({ name, ok });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
  if (!ok) process.exitCode = 1;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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
async function call(jar, method, path, body) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...(jar ? { Cookie: jar.header() } : {}),
      Origin: BASE,
    },
    body: body ? JSON.stringify(body) : undefined,
    redirect: "manual",
  });
  if (jar) jar.absorb(res);
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* html */ }
  return { status: res.status, json, text };
}

async function main() {
  const admin = new Jar();
  const login = await call(admin, "POST", "/api/auth/sign-in/email", { email: ADMIN_EMAIL, password: ADMIN_PASSWORD });
  step("admin sign-in", login.status === 200, `got ${login.status}`);

  const cfg = await call(admin, "GET", "/api/admin/outbox");
  step("outbox reports email_configured=true with the stub key", cfg.json?.email_configured === true, JSON.stringify(cfg.json?.counts));

  const prod = await call(admin, "POST", "/api/db/products", { title: `E2E Sender ${uniq}`, price: 7, stock: 5, category: "E2E" });
  const product = prod.json?.data?.[0];
  step("sender-check product created", !!product?.id);

  const buyer = new Jar();
  const buyerEmail = `sender-${uniq}@example.com`;
  const signup = await call(buyer, "POST", "/api/auth/sign-up/email", { email: buyerEmail, password: "E2eBuyer!234", name: "Sender Buyer" });
  step("buyer sign-up", signup.status === 200, `got ${signup.status}`);

  // ── success path ──────────────────────────────────────────────────
  const o1 = await call(buyer, "POST", "/api/orders", { product_id: product.id, quantity: 1, customer_email: buyerEmail });
  const order1 = o1.json?.order;
  step("order placed (stub phase)", o1.status === 201 && !!order1?.order_number, `status ${o1.status}`);
  const flush1 = await call(admin, "POST", "/api/admin/outbox");
  step("force flush accepted", flush1.status === 200 && flush1.json?.email_configured === true);
  const sent = await call(admin, "GET", "/api/admin/outbox?status=sent");
  const sentRow = (sent.json?.emails || []).find((r) => r.to_email === buyerEmail && (r.subject || "").includes(order1.order_number));
  step("customer row marked SENT on stub 2xx (with sent_at)", !!sentRow && !!sentRow.sent_at && Number(sentRow.attempts) === 0, sentRow ? sentRow.subject : "row not sent");
  const adminSent = (sent.json?.emails || []).some((r) => r.to_email === ADMIN_EMAIL && (r.subject || "").includes(order1.order_number));
  step("admin new-order alert also sent", adminSent);

  const stubReqs = fs.readFileSync(STUB_LOG, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l));
  const payload = stubReqs.find((r) => (r.to || []).includes(buyerEmail) && (r.subject || "").includes(order1.order_number));
  step("stub received a complete payload (from/to/subject/html/text)",
    !!payload && typeof payload.from === "string" && payload.from.includes("stub@stub.test") &&
    payload.html.includes("#0C2254") && (payload.text || "").length > 40,
    payload ? payload.subject : "payload missing");

  // ── failure path: retries with backoff, then terminal FAILED ─────
  const failEmail = `fail-${uniq}@stub.test`;
  const o2 = await call(buyer, "POST", "/api/orders", { product_id: product.id, quantity: 1, customer_email: failEmail });
  const order2 = o2.json?.order;
  step("failing-recipient order placed", o2.status === 201 && !!order2?.order_number, `status ${o2.status}`);
  const rowFor = async (status) => {
    const r = await call(admin, "GET", `/api/admin/outbox?status=${status}`);
    return (r.json?.emails || []).find((x) => x.to_email === failEmail && (x.subject || "").includes(order2.order_number));
  };
  // Drain any pre-existing queued rows first (each force-flush takes
  // the oldest 100); the failing row must have been attempted once.
  for (let i = 0; i < 4; i++) {
    await call(admin, "POST", "/api/admin/outbox");
    const probe = await rowFor("pending");
    if (probe && Number(probe.attempts) >= 1) break;
  }
  let row = await rowFor("pending");
  step("provider 500 → row stays PENDING with attempts=1 and the error recorded",
    !!row && Number(row.attempts) === 1 && (row.error || "").includes("500"), row ? `attempts=${row.attempts} error=${row.error}` : "row missing");
  await sleep(700);
  await call(admin, "POST", "/api/admin/outbox");
  row = await rowFor("pending");
  step("after backoff, retry happens (attempts=2, still pending)", !!row && Number(row.attempts) === 2, row ? `attempts=${row.attempts}` : "row missing");
  await sleep(1200);
  await call(admin, "POST", "/api/admin/outbox");
  const failedRow = await rowFor("failed");
  step("third failure → row FAILED with the provider error (never fake-sent)",
    !!failedRow && Number(failedRow.attempts) === 3 && (failedRow.error || "").includes("500"), failedRow ? `attempts=${failedRow.attempts}` : "row missing");
  const notSent = await rowFor("sent");
  step("failing row was never marked sent", !notSent);

  const failed = results.filter((r) => !r.ok);
  console.log(`\n[sender-check] ${results.length - failed.length}/${results.length} checks passed`);
  if (failed.length) process.exit(1);
}

main().catch((e) => { console.error("SENDER CHECK ERROR:", e); process.exit(2); });
