#!/usr/bin/env node
/**
 * AccountStoreOne — local Resend STUB for sender tests. NEVER calls the
 * real Resend API. The app server is pointed at it via
 * RESEND_API_BASE_URL=http://127.0.0.1:<port>.
 *
 *   POST /emails  → records the JSON payload to the log file;
 *                   recipients containing "fail@" get a 500, everyone
 *                   else gets 200 { id }.
 *
 * Usage: STUB_PORT=4199 STUB_LOG=/tmp/stub-requests.jsonl \
 *          node scripts/email-stub-server.mjs
 */
import http from "node:http";
import fs from "node:fs";

const port = Number(process.env.STUB_PORT || 4199);
const logFile = process.env.STUB_LOG || "/tmp/stub-requests.jsonl";
fs.writeFileSync(logFile, "");

const server = http.createServer((req, res) => {
  if (req.method === "POST" && req.url === "/emails") {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      let parsed = null;
      try { parsed = JSON.parse(body); } catch { /* keep raw */ }
      fs.appendFileSync(logFile, JSON.stringify(parsed) + "\n");
      const tos = Array.isArray(parsed?.to) ? parsed.to : [];
      const bad = tos.some((t) => String(t).toLowerCase().startsWith("fail"));
      if (bad) {
        res.writeHead(500, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ message: "stub: recipient rejected" }));
      } else {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ id: `stub-${Date.now()}` }));
      }
    });
    return;
  }
  res.writeHead(404, { "Content-Type": "application/json" });
  res.end(JSON.stringify({ error: "not found" }));
});
server.listen(port, "127.0.0.1", () => console.log(`stub listening on ${port}, logging to ${logFile}`));
