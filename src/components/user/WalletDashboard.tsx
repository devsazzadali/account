"use client";

// AccountStoreOne — wallet dashboard (REAL wallet).
// Balance and history come from /api/wallet: the balance is the wallets
// row, the history is the append-only wallet_transactions ledger.
//
// Top-ups are MANUAL (owner decision 2026-12-05): the buyer sends USD
// by an admin-configured international method (Bank Transfer / Wise /
// Payoneer — Settings → Payments), then submits a claim here with the
// method, amount and transfer reference. A full admin verifies the
// claim in the Payment Verification queue; only then is the wallet
// credited (exactly once, server-side compare-and-set). Refunds from
// orders and disputes also land here as ledger credits.

import React, { useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { motion } from "framer-motion";
import {
  Wallet, ArrowDownLeft, ArrowUpRight, Clock,
  ShoppingBag, RefreshCw, DollarSign, Landmark, Loader2, Send, CheckCircle2, XCircle,
  ImagePlus, X, ArrowLeft
} from "lucide-react";
import { toast } from "react-hot-toast";

interface LedgerTx {
  id: string;
  type: string;
  amount: number;
  // The wallet_transactions table has NO balance_after / description
  // columns — the old UI read them anyway, which is why every row
  // printed "BALANCE $NaN" (WS4-F3). The running balance is now
  // reconstructed from the ledger itself (see runningBalances below)
  // and the human text comes from the row's note.
  note: string | null;
  created_at: string;
}

/** Human labels for ledger type codes (WS4-F6) — buyers never see a
 *  raw code like `admin_adjustment`. */
const TX_LABELS: Record<string, string> = {
  purchase: "Order payment",
  refund: "Refund",
  topup: "Wallet top-up",
  deposit: "Wallet top-up",
  admin_adjustment: "Store adjustment",
  adjustment: "Adjustment",
  withdrawal: "Withdrawal",
  bonus: "Bonus credit",
};

interface Claim {
  id: string;
  method: string;
  amount: number;
  trx_id: string;
  proof_url: string | null;
  status: string; // pending | approved | rejected
  admin_note: string | null;
  created_at: string;
}

interface ManualMethod {
  id: string;
  label: string;
  details: string;
  instructions: string;
}

const txStyle: Record<string, { bg: string; border: string; icon: React.ReactNode; text: string }> = {
  topup: { bg: "bg-teal-50", border: "border-teal-100", icon: <ArrowDownLeft size={16} className="text-teal-600" />, text: "text-teal-700" },
  refund: { bg: "bg-emerald-50", border: "border-emerald-100", icon: <ArrowDownLeft size={16} className="text-emerald-500" />, text: "text-emerald-600" },
  purchase: { bg: "bg-slate-50", border: "border-slate-100", icon: <ArrowUpRight size={16} className="text-slate-500" />, text: "text-slate-600" },
  adjustment: { bg: "bg-slate-50", border: "border-slate-100", icon: <DollarSign size={16} className="text-slate-500" />, text: "text-slate-600" },
  admin_adjustment: { bg: "bg-primary-50", border: "border-primary-100", icon: <DollarSign size={16} className="text-primary-500" />, text: "text-primary-700" },
};

export function WalletDashboard() {
  const [balance, setBalance] = useState(0);
  const [ledger, setLedger] = useState<LedgerTx[]>([]);
  const [ledgerShown, setLedgerShown] = useState(20);
  const [claims, setClaims] = useState<Claim[]>([]);
  const [loading, setLoading] = useState(true);

  const [payConfig, setPayConfig] = useState<any>(null);
  const [methodId, setMethodId] = useState("");
  const [amount, setAmount] = useState("");
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [claimBusy, setClaimBusy] = useState(false);
  // Proof screenshot (item 8b): uploaded through /api/upload (purpose
  // "proofs") BEFORE the claim is submitted; the claim then carries
  // the returned URL and the reference becomes optional.
  const [proofUrl, setProofUrl] = useState("");
  const [proofBusy, setProofBusy] = useState(false);
  const proofInputRef = useRef<HTMLInputElement>(null);
  // Item 8c: checkout sends buyers here with ?returnTo=/checkout/…
  // (or an order page) — show the way back while that intent lasts.
  const searchParams = useSearchParams();
  const returnToRaw = searchParams.get("returnTo") || "";
  const returnTo = /^\/(checkout|order)\//.test(returnToRaw) ? returnToRaw : "";
  const returnLabel = returnTo.startsWith("/checkout/") ? "Back to checkout" : "Back to your order";

  async function fetchData() {
    setLoading(true);
    try {
      const [w, cfg] = await Promise.all([
        fetch("/api/wallet", { credentials: "same-origin" }).then((r) => r.json()),
        fetch("/api/payments/config").then((r) => r.json()).catch(() => null),
      ]);
      setBalance(Number(w.wallet?.balance ?? w.balance) || 0);
      setLedger(w.transactions || []);
      setClaims(w.claims || []);
      if (cfg) {
        setPayConfig(cfg);
        const methods: ManualMethod[] = cfg.manual?.methods || [];
        if (methods.length && !methodId) setMethodId(methods[0].id);
      }
    } catch {
      toast.error("Could not load wallet");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { fetchData(); }, []);

  // Running balance per row, reconstructed exactly (WS4-F3): rows are
  // newest-first and the headline balance is the CURRENT balance, so
  // row i's balance-after = current balance − Σ amounts of the rows
  // newer than it. Correct for every visible row even when the API's
  // 100-row window truncates older history.
  const runningBalances: number[] = [];
  {
    let acc = balance;
    for (const t of ledger) {
      runningBalances.push(acc);
      acc -= Number(t.amount) || 0;
    }
  }
  const LEDGER_PAGE = 20;
  const visibleLedger = ledger.slice(0, ledgerShown);

  const totalIn = ledger.filter((t) => Number(t.amount) > 0).reduce((a, t) => a + Number(t.amount), 0);
  const totalOut = ledger.filter((t) => Number(t.amount) < 0).reduce((a, t) => a + Math.abs(Number(t.amount)), 0);
  const pendingCount = claims.filter((c) => c.status === "pending").length;

  const manual = payConfig?.manual as { enabled: boolean; methods: ManualMethod[]; instructions: string } | undefined;
  const methods: ManualMethod[] = manual?.methods || [];
  const selectedMethod = methods.find((m) => m.id === methodId) || methods[0];

  async function uploadProof(file: File) {
    if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type)) { toast.error("Attach a screenshot image (PNG, JPG, WEBP or GIF)"); return; }
    if (file.size > 5 * 1024 * 1024) { toast.error("That image is larger than 5 MB"); return; }
    setProofBusy(true);
    try {
      const form = new FormData();
      form.append("file", file);
      form.append("purpose", "proofs");
      const res = await fetch("/api/upload", { method: "POST", credentials: "same-origin", body: form });
      const json = await res.json();
      if (!res.ok || !json.url) throw new Error(json.error || "Upload failed");
      setProofUrl(json.url);
      toast.success("Screenshot attached");
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setProofBusy(false);
    }
  }

  async function submitClaim() {
    const amt = Number(amount);
    if (!selectedMethod) { toast.error("Choose a payment method"); return; }
    if (!amt || !Number.isFinite(amt) || amt <= 0) { toast.error("Enter the amount you sent (USD)"); return; }
    if (amt > 10000) { toast.error("Top-up claims are limited to $10,000 per claim"); return; }
    // Either evidence works (item 8b): the transfer reference OR the
    // payment screenshot — at least one is required, server-checked.
    const ref = reference.trim();
    if (ref && ref.length < 4) { toast.error("The transfer reference looks too short — check it, or attach a screenshot instead"); return; }
    if (!ref && !proofUrl) { toast.error("Enter the transfer reference / transaction ID, or attach a screenshot of your payment"); return; }
    setClaimBusy(true);
    try {
      const res = await fetch("/api/wallet", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ method: selectedMethod.id, amount: amt, reference: ref || undefined, note: note.trim() || undefined, proofUrl: proofUrl || undefined }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Could not submit the claim");
      toast.success("Claim submitted — your wallet is credited once the store verifies the payment");
      setAmount("");
      setReference("");
      setNote("");
      setProofUrl("");
      await fetchData();
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setClaimBusy(false);
    }
  }

  function timeAgo(iso: string) {
    const diff = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
    if (diff < 1) return "just now";
    if (diff < 60) return `${diff}m ago`;
    if (diff < 1440) return `${Math.floor(diff / 60)}h ago`;
    return `${Math.floor(diff / 1440)}d ago`;
  }

  if (loading) {
    return (
      <div className="py-20 flex flex-col items-center gap-3">
        <RefreshCw className="animate-spin text-primary-600" size={28} />
        <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">Loading Wallet...</p>
      </div>
    );
  }

  return (
    <div className="space-y-6 font-sans pb-10">
      {/* Balance hero */}
      <div className="relative bg-gradient-to-br from-primary-700 via-primary-800 to-[#052e1b] rounded-[2.5rem] p-8 overflow-hidden shadow-panel">
        <div className="absolute top-0 right-0 w-64 h-64 bg-primary-500/25 blur-[80px] rounded-full" />
        <div className="absolute -bottom-24 -left-10 w-72 h-72 bg-teal-400/15 blur-[90px] rounded-full" />
        <div className="absolute top-0 inset-x-0 h-px bg-gradient-to-r from-transparent via-white/40 to-transparent" />
        <div className="relative z-10">
          <div className="flex items-center gap-3 mb-6">
            <div className="w-10 h-10 rounded-2xl bg-white/10 border border-white/20 flex items-center justify-center">
              <Wallet size={20} className="text-white" />
            </div>
            <div>
              <p className="text-[9px] font-black text-white/50 uppercase tracking-widest">Wallet Balance</p>
              <p className="text-[10px] font-bold text-white/70">Spendable on any order</p>
            </div>
          </div>
          <div className="text-4xl font-display font-black text-white mb-1 tabular-nums tracking-tight">${balance.toFixed(2)}</div>
          <p className="text-[11px] text-white/50 font-bold uppercase tracking-widest">USD · Updated in real time</p>

          <div className="grid grid-cols-3 gap-4 mt-8">
            {[
              { label: "Total Credited", value: `$${totalIn.toFixed(2)}`, icon: <ArrowDownLeft size={14} /> },
              { label: "Total Spent", value: `$${totalOut.toFixed(2)}`, icon: <ShoppingBag size={14} /> },
              { label: "Pending Top-ups", value: pendingCount, icon: <Clock size={14} /> },
            ].map((s, i) => (
              <div key={i} className="bg-white/[0.08] backdrop-blur border border-white/[0.14] rounded-2xl p-4 text-center shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]">
                <div className="text-white/50 flex justify-center mb-1">{s.icon}</div>
                <div className="text-lg font-black text-white">{s.value}</div>
                <div className="text-[8px] font-bold text-white/40 uppercase tracking-widest">{s.label}</div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Add money */}
      <div className="bg-white rounded-[2rem] border border-slate-900/[0.07] p-6 shadow-card space-y-5">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2">
            <Landmark size={16} className="text-primary-600" />
            <h3 className="text-xs font-black text-slate-900 uppercase tracking-widest">Add Money</h3>
          </div>
          {returnTo && (
            <a href={returnTo} className="inline-flex items-center gap-1.5 text-[11px] font-black uppercase tracking-widest text-primary-700 hover:text-primary-800">
              <ArrowLeft size={13} /> {returnLabel}
            </a>
          )}
        </div>

        {!manual ? (
          <p className="text-sm text-slate-400 font-medium">Loading payment methods…</p>
        ) : !manual.enabled ? (
          <p className="text-sm text-slate-400 font-medium">Top-ups are currently unavailable. Please contact support for help adding money to your wallet. Refunds still credit here automatically.</p>
        ) : (
          <>
            {manual.instructions && (
              <p className="text-sm text-slate-500 font-medium leading-relaxed whitespace-pre-line">{manual.instructions}</p>
            )}

            <div className="space-y-3">
              {methods.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setMethodId(m.id)}
                  className={`w-full text-left rounded-2xl border p-4 transition-all ${selectedMethod?.id === m.id ? "bg-primary-50 border-primary-300 ring-1 ring-primary-400/30" : "bg-white border-slate-900/[0.08] hover:border-primary-400/60"}`}
                >
                  <span className="text-xs font-black uppercase tracking-widest text-slate-900">{m.label}</span>
                  {m.details ? (
                    <span className="block mt-2 text-[13px] font-semibold text-slate-700 whitespace-pre-line">{m.details}</span>
                  ) : (
                    <span className="block mt-2 text-[12px] font-medium text-slate-400">Payment details for this method are being updated — please contact support before sending.</span>
                  )}
                  {m.instructions && <span className="block mt-1.5 text-[11px] font-medium text-slate-400">{m.instructions}</span>}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input value={amount} onChange={(e) => setAmount(e.target.value)} type="number" min="0.01" max="10000" step="0.01" placeholder="Amount you sent (USD)" className="field rounded-2xl px-4 py-3 text-sm font-bold" />
              <input value={reference} onChange={(e) => setReference(e.target.value)} type="text" maxLength={80} placeholder="Transfer reference / transaction ID" className="field rounded-2xl px-4 py-3 text-sm font-bold" />
            </div>
            <input value={note} onChange={(e) => setNote(e.target.value)} type="text" maxLength={300} placeholder="Note for the store (optional) — e.g. the name you sent from" className="field w-full rounded-2xl px-4 py-3 text-sm font-medium" />
            {/* Proof screenshot (item 8b): either the reference above or
                a screenshot of the payment proves the claim. */}
            <div>
              <input
                ref={proofInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                className="hidden"
                onChange={(e) => { const f = e.target.files?.[0]; if (f) uploadProof(f); e.target.value = ""; }}
              />
              {proofUrl ? (
                <div className="flex items-center gap-3 rounded-2xl border border-emerald-100 bg-emerald-50/70 px-4 py-3">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={proofUrl} alt="Payment screenshot" className="w-12 h-12 rounded-xl object-cover border border-emerald-100" />
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-black text-emerald-800">Screenshot attached</p>
                    <p className="text-[10px] text-emerald-600 font-medium">The store will verify your claim against this image.</p>
                  </div>
                  <button type="button" onClick={() => setProofUrl("")} className="p-2 rounded-xl text-emerald-700 hover:bg-emerald-100 transition-colors" aria-label="Remove screenshot">
                    <X size={14} />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={proofBusy}
                  onClick={() => proofInputRef.current?.click()}
                  className="w-full flex items-center justify-center gap-2 rounded-2xl border border-dashed border-slate-300 px-4 py-3.5 text-[11px] font-black uppercase tracking-widest text-slate-500 hover:border-primary-400 hover:text-primary-700 transition-colors disabled:opacity-50"
                >
                  {proofBusy ? <Loader2 size={14} className="animate-spin" /> : <ImagePlus size={14} />}
                  {proofBusy ? "Uploading…" : "Attach a screenshot of your payment (optional)"}
                </button>
              )}
              <p className="mt-2 text-[10px] text-slate-400 font-medium">Add your transfer reference above, or attach the screenshot — either one works.</p>
            </div>
            <button disabled={claimBusy} onClick={submitClaim} className="btn-primary w-full sm:w-auto px-6 py-3.5 rounded-2xl text-[11px] font-black uppercase tracking-widest disabled:opacity-40 flex items-center justify-center gap-2">
              {claimBusy ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />} Submit Claim for Verification
            </button>
            <p className="text-[10px] text-slate-400 font-medium">Send the money first, then submit this claim. Your balance is credited only after the store verifies the payment — a claim on its own does not add money.</p>
          </>
        )}

        {claims.length > 0 && (
          <div className="space-y-2 pt-2">
            <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Your top-up claims</p>
            {claims.slice(0, 10).map((c) => (
              <div key={c.id} className={`flex items-center justify-between gap-3 rounded-2xl px-4 py-3 border ${c.status === "pending" ? "bg-amber-50 border-amber-100" : c.status === "approved" ? "bg-emerald-50 border-emerald-100" : "bg-red-50 border-red-100"}`}>
                <div className="min-w-0 flex items-center gap-3">
                  {c.proof_url && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={c.proof_url} alt="Payment screenshot" className="w-9 h-9 rounded-lg object-cover border border-slate-200 shrink-0" />
                  )}
                  <div className="min-w-0">
                    <span className={`text-xs font-bold ${c.status === "pending" ? "text-amber-800" : c.status === "approved" ? "text-emerald-800" : "text-red-700"}`}>
                      ${Number(c.amount).toFixed(2)} · {c.method}
                    </span>
                    <span className="block text-[10px] text-slate-400 font-medium truncate">{c.trx_id.startsWith("PROOF-") ? "Screenshot proof" : `Ref ${c.trx_id}`} · {timeAgo(c.created_at)}{c.status === "rejected" && c.admin_note ? ` · Store note: ${c.admin_note}` : ""}</span>
                  </div>
                </div>
                {c.status === "pending" && <span className="text-[9px] font-black uppercase tracking-widest text-amber-500 flex items-center gap-1.5 shrink-0"><Clock size={11} /> Awaiting verification</span>}
                {c.status === "approved" && <span className="text-[9px] font-black uppercase tracking-widest text-emerald-600 flex items-center gap-1.5 shrink-0"><CheckCircle2 size={11} /> Credited</span>}
                {c.status === "rejected" && <span className="text-[9px] font-black uppercase tracking-widest text-red-500 flex items-center gap-1.5 shrink-0"><XCircle size={11} /> Not verified</span>}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Ledger */}
      <div className="bg-white rounded-[2rem] border border-slate-900/[0.07] shadow-card overflow-hidden">
        <div className="flex items-center justify-between p-6 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <Clock size={15} className="text-primary-600" />
            <h3 className="text-xs font-black text-slate-900 uppercase tracking-widest">Wallet Ledger</h3>
          </div>
          <span className="text-[9px] font-black text-slate-400 uppercase tracking-widest">{ledger.length} Records</span>
        </div>
        {ledger.length === 0 ? (
          <div className="py-16 text-center">
            <Wallet size={40} className="mx-auto text-slate-200 mb-3" />
            <p className="text-sm font-bold text-slate-400">No wallet activity yet</p>
            <p className="text-[11px] text-slate-300 mt-1">Top-ups, purchases and refunds will appear here.</p>
          </div>
        ) : (
          <div>
            <div className="divide-y divide-slate-50">
              {visibleLedger.map((tx, i) => {
                const cfg = txStyle[tx.type] || txStyle.adjustment;
                const amt = Number(tx.amount);
                const label = TX_LABELS[tx.type] || "Wallet activity";
                return (
                  <motion.div key={tx.id} initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: Math.min(i, 10) * 0.03 }} className="flex items-center gap-4 px-6 py-4 hover:bg-slate-50 transition-all">
                    <div className={`w-9 h-9 rounded-xl ${cfg.bg} border ${cfg.border} flex items-center justify-center shrink-0`}>{cfg.icon}</div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-bold text-slate-900 truncate">{label}</p>
                      <p className="text-[10px] text-slate-400 font-bold uppercase tracking-widest truncate">
                        {tx.note ? `${tx.note} · ` : ""}{timeAgo(tx.created_at)} · Balance ${runningBalances[i].toFixed(2)}
                      </p>
                    </div>
                    <span className={`text-sm font-black ${cfg.text}`}>{amt >= 0 ? "+" : "−"}${Math.abs(amt).toFixed(2)}</span>
                  </motion.div>
                );
              })}
            </div>
            {/* Bounded rendering (WS4-F5): long ledgers page in instead
                of rendering every row at once. */}
            {ledger.length > visibleLedger.length && (
              <button
                type="button"
                onClick={() => setLedgerShown((n) => n + LEDGER_PAGE)}
                className="w-full py-3.5 text-[10px] font-black uppercase tracking-widest text-primary-700 hover:bg-primary-50 transition-colors border-t border-slate-100"
              >
                Show more ({ledger.length - visibleLedger.length} older)
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
