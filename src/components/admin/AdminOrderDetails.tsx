"use client";

import React, { useEffect, useState } from "react";
import { orderCode } from "../../lib/order-ref";
import {
  MessageCircle,
  Mail,
  XCircle,
  Upload,
  Clock,
  Package,
  ChevronRight,
  History,
  Zap,
  PlusCircle,
  Loader2,
  CheckCircle,
  Settings,
  X,
  ArrowRight,
  Activity,
  Play,
  Download,
  Eye,
  Send
} from "lucide-react";
import { db } from "../../lib/dbclient";
import { auth } from "../../lib/auth-client";
import { toast } from "react-hot-toast";
import { lsGet, lsSet } from "@/src/lib/storage";

interface OrderDetailsProps {
  order: any;
  onBack: () => void;
  setActiveTab?: (tab: string) => void;
}

const STEPS = [
  { id: 1, label: "New Order" },
  { id: 2, label: "PREPARING" },
  { id: 3, label: "Delivering" },
  { id: 4, label: "Completed" }
];

const EVENT_LABELS: Record<string, string> = {
  created: "Order placed",
  payment_submitted: "Payment submitted by buyer",
  payment_verified: "Payment verified — escrow started",
  payment_rejected: "Payment rejected",
  trading_started: "Seller changed order status to: Preparing",
  delivered: "Credentials delivered",
  delivery_confirmed: "Seller confirmed delivery",
  delivery_resent: "Delivery resent to buyer",
  completed: "Order completed — escrow released",
  canceled: "Order canceled",
  auto_canceled: "Auto-cancelled — not delivered in the promised window, refunded",
  refunded: "Refunded to buyer wallet",
  dispute_opened: "Dispute opened by buyer",
  dispute_resolved: "Dispute resolved",
  progress: "Progress update",
  proof_added: "Proof attached",
  partial_confirmed: "Buyer confirmed the delivered part",
  partial_canceled: "Remainder cancelled — pro-rated refund",
};

/** Accounts Info delivery form — the seller-desk field layout (Z2U
 *  parity). The four `required` fields are the ones Z2U marks with *;
 *  the same spec drives the form, the bulk CSV template and the CSV
 *  upload parser, so the three can never drift apart. */
interface DeliveryUnitField { key: string; label: string; required?: boolean; placeholder?: string }
const DELIVERY_UNIT_FIELDS: DeliveryUnitField[] = [
  { key: "login_account", label: "Login Account", required: true },
  { key: "login_password", label: "Login Password", required: true },
  { key: "two_factor_code", label: "2FA Code", required: true, placeholder: "If not filled in (none)" },
  { key: "cookies", label: "cookies", required: true, placeholder: "If not filled in (none)" },
  { key: "secondary_password", label: "Secondary Password(Security Answer)", placeholder: "If not filled in (none)" },
  { key: "reg_last_name", label: "Account registration information (Last Name)" },
  { key: "reg_first_name", label: "Account registration information (First Name)" },
  { key: "reg_country", label: "Account registration information (Country)" },
  { key: "reg_dob", label: "Account registration information (date of birth)" },
  { key: "bind_email", label: "Bind Email Address" },
  { key: "bind_mailbox_password", label: "Bind Mailbox Password" },
  { key: "bind_security_1", label: "Bind mailbox security issue 1" },
  { key: "secret_answer_1", label: "Secret Answer 1" },
  { key: "bind_security_2", label: "Bind mailbox security issue 2" },
  { key: "secret_answer_2", label: "Secret Answer 2" },
  { key: "bind_security_3", label: "Bind mailbox security issue 3" },
  { key: "secret_answer_3", label: "Secret Answer 3" },
  { key: "additional_info", label: "Additional information" },
];

type DeliveryUnit = Record<string, string>;

/** Minimal CSV reader (quoted fields, embedded commas/newlines) — the
 *  bulk template is a flat accounts sheet, so no dependency is needed. */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
      } else cell += ch;
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === ",") {
      row.push(cell); cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); cell = "";
      rows.push(row); row = [];
    } else cell += ch;
  }
  if (cell !== "" || row.length > 0) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}

function csvEscape(v: string): string {
  return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

/** Audit trail: the order_events rows when present; older orders fall
 *  back to the order's own timestamps. */
function OrderTimeline({ order }: { order: any }) {
  const events: { at: string; label: string; detail?: string | null }[] = [];
  if (Array.isArray(order?.events) && order.events.length > 0) {
    for (const e of order.events) {
      events.push({ at: e.created_at, label: EVENT_LABELS[e.event] || e.event, detail: e.detail });
    }
  } else {
    if (order?.created_at) events.push({ at: order.created_at, label: "Order placed" });
    if (order?.paid_at) events.push({ at: order.paid_at, label: "Payment verified — escrow started" });
    if (order?.delivered_at) events.push({ at: order.delivered_at, label: "Credentials delivered" });
    if (order?.funds_released_at) events.push({ at: order.funds_released_at, label: "Escrow released" });
    if (order?.status === "Canceled") events.push({ at: order.created_at, label: "Order canceled" });
  }
  if (events.length === 0) return <p className="text-[12px] font-bold text-slate-400">No timeline entries yet.</p>;
  return (
    <div className="space-y-4">
      {events.map((e, i) => (
        <div key={i} className="flex gap-4">
          <div className="flex flex-col items-center">
            <span className={`w-2.5 h-2.5 rounded-full mt-1 ${i === events.length - 1 ? "bg-primary-500/50" : "bg-slate-300"}`} />
            {i < events.length - 1 && <span className="w-px flex-1 bg-slate-200 mt-1" />}
          </div>
          <div className="pb-1">
            <p className="text-[13px] font-black text-slate-900">{e.label}</p>
            <p className="text-[11px] font-bold text-slate-400">{new Date(e.at).toLocaleString()}{e.detail ? ` · ${e.detail}` : ""}</p>
          </div>
        </div>
      ))}
    </div>
  );
}

function MetadataItem({ label, value }: any) {
  return (
    <div className="space-y-1">
      <div className="text-[10px] font-semibold text-slate-500 uppercase tracking-[0.18em]">{label}</div>
      <div className="text-[15px] font-semibold text-slate-900 tracking-tight break-words">{value}</div>
    </div>
  );
}

function LedgerItem({ label, value }: any) {
  return (
    <div className="flex justify-between items-center">
      <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide">{label}</span>
      <span className="text-[13px] font-bold text-slate-900 text-right">{value}</span>
    </div>
  );
}

function FormInput({ label, value, onChange, type = "text", required = false, placeholder = "" }: any) {
  return (
    <div className="space-y-3">
      <label className="text-[10px] font-black text-slate-400 uppercase tracking-[0.3em] flex items-center gap-2">
        {required && <div className="w-1.5 h-1.5 rounded-full bg-red-500" />}
        {label}
      </label>
      <input 
        type={type}
        value={value || ""} 
        onChange={(e) => onChange(e.target.value)} 
        placeholder={placeholder}
        className="w-full h-12 px-5 bg-slate-50/50 border border-slate-200 rounded-2xl text-[14px] font-bold outline-none focus:border-primary-400 focus:ring-4 focus:ring-red-500/5 transition-all" 
      />
    </div>
  );
}

export function AdminOrderDetails({ order, onBack, setActiveTab }: OrderDetailsProps) {
  const [status, setStatus] = useState(order?.status || "New Order");
  const [loading, setLoading] = useState(false);

  // Accounts Info delivery workspace: one unit of account info per
  // Submit (the server stores them on orders.delivery_data and mirrors
  // the first unit into the credential_* fields the buyer's vault
  // reads — so nothing about the buyer side had to change).
  const emptyUnitForm = () => Object.fromEntries(DELIVERY_UNIT_FIELDS.map((f) => [f.key, ""])) as DeliveryUnit;
  const [unitForm, setUnitForm] = useState<DeliveryUnit>(emptyUnitForm);
  const [isSubmittingUnit, setIsSubmittingUnit] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [showStartModal, setShowStartModal] = useState(false);
  const [showUnitsModal, setShowUnitsModal] = useState(false);
  const [showCancelModal, setShowCancelModal] = useState(false);

  // P1: fresh detail (events trail, dispute record, remarks, variant,
  // coupon, ETA timestamps) — the list row only carries table columns.
  const [detail, setDetail] = useState<any>(null);
  const [remarks, setRemarks] = useState(order?.internal_remarks || "");
  const [savingRemarks, setSavingRemarks] = useState(false);

  // Fulfilment types: progress notes, proofs, service completion,
  // partial-delivery controls.
  const [progressNote, setProgressNote] = useState("");
  const [proofNote, setProofNote] = useState("");
  const [proofKind, setProofKind] = useState("completion");
  const [proofBusy, setProofBusy] = useState(false);
  const [completionNote, setCompletionNote] = useState("");
  const [deliverUnits, setDeliverUnits] = useState("1");
  const [intakeLabels, setIntakeLabels] = useState<Record<string, string>>({});

  async function loadDetail() {
    if (!order?.id) return;
    try {
      const r = await fetch(`/api/orders/${order.id}`, { credentials: "same-origin" });
      const j = await r.json();
      if (j?.order) {
        setDetail(j.order);
        // The panel's status follows the freshly fetched order, not
        // the (possibly stale) list-row prop or the action echo — after
        // any action the whole panel re-renders from server truth.
        if (j.order.status) setStatus(j.order.status);
        if (typeof j.order.internal_remarks === "string") setRemarks(j.order.internal_remarks);
      }
    } catch { /* keep last state */ }
  }

  useEffect(() => { loadDetail(); }, [order?.id]);

  const d = detail || order;
  const disputeReason = d?.dispute?.reason || order?.dispute_reason || null;

  // Buyer display name — never "Anonymous" when any real identifier
  // exists: API buyer_name (profile full name → profile username →
  // order username) → local fallbacks → the email prefix.
  const buyerEmail = d?.customer_email || order?.customer_email || "";
  const buyerName =
    d?.buyer_name || order?.buyer_name ||
    d?.username || order?.username ||
    (buyerEmail.includes("@") ? buyerEmail.split("@")[0] : "") ||
    "Anonymous";
  const buyerUsername = d?.buyer_username || order?.buyer_username || d?.username || order?.username || null;

  // Accounts Info delivery state (orders.delivery_data).
  const deliveryUnits: DeliveryUnit[] = Array.isArray(d?.delivery_data?.units) ? d.delivery_data.units : [];
  const deliveryConfirmedAt: string | null = d?.delivery_data?.confirmed_at || null;
  const settledForDelivery =
    d?.payment_status === "paid" || Number(d?.total_price ?? order?.total_price ?? 0) === 0;

  // Intake labels from the product category's public intake schema.
  const productCategoryName = (Array.isArray(order?.products) ? order.products[0] : order?.products)?.category;
  useEffect(() => {
    if (!d?.intake_data || !productCategoryName) return;
    fetch(`/api/db/categories?name=eq.${encodeURIComponent(productCategoryName)}`)
      .then((r) => r.json())
      .then((j) => {
        const schema = j?.data?.[0]?.intake_schema;
        if (Array.isArray(schema)) {
          const map: Record<string, string> = {};
          for (const f of schema) if (f?.key) map[String(f.key)] = String(f.label || f.key);
          setIntakeLabels(map);
        }
      })
      .catch(() => {});
  }, [productCategoryName, !!d?.intake_data]);

  async function saveRemarks() {
    setSavingRemarks(true);
    try {
      const { error } = await db.from("orders").update({ internal_remarks: remarks }).eq("id", order.id);
      if (error) throw error;
      toast.success("Internal remarks saved");
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setSavingRemarks(false);
    }
  }

  if (!order) return null;

  const product = Array.isArray(order.products) ? order.products[0] : order.products;
  const currentStep = STEPS.findIndex(s => s.label.toUpperCase() === status.toUpperCase()) + 1 || 1;

  // Fulfilment types derived state.
  const isService = product?.fulfilment_type === "service";
  const deliveredQty = d?.delivered_quantity ?? order?.delivered_quantity ?? 0;
  const orderQty = d?.quantity ?? order?.quantity ?? 1;
  const isPartial = d?.payment_status === "paid" && deliveredQty > 0 && deliveredQty < orderQty && ["PREPARING", "Delivering"].includes(status);
  const proofs: any[] = Array.isArray(d?.proofs) ? d.proofs : [];
  const intakeEntries: [string, string][] = d?.intake_data
    ? Object.entries(d.intake_data).filter(([, v]) => String(v).trim() !== "").map(([k, v]) => [k, String(v)] as [string, string])
    : [];
  const humanizeKey = (k: string) => intakeLabels[k] || k.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
  const orderClosed = ["Completed", "Canceled", "Refunded"].includes(status);

  // All order mutations go through the transactional action API — the
  // generic table endpoint refuses order writes by design, so stock,
  // escrow, wallet and delivery bookkeeping can never be skipped.
  async function orderAction(action: string, extra: Record<string, unknown> = {}) {
    setLoading(true);
    try {
      const res = await fetch(`/api/orders/${order.id}`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, ...extra }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Action failed");
      if (json.order?.status) setStatus(json.order.status);
      toast.success("Done — order updated");
      await loadDetail();
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setLoading(false);
      setShowStartModal(false);
      setShowCancelModal(false);
    }
  }

  // Proof upload: file goes through the existing upload adapter
  // (bucket "proofs"), then the proof row is attached via the action API.
  async function handleProofUpload(file: File | null) {
    if (!file) return;
    setProofBusy(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("bucket", "proofs");
      const up = await fetch("/api/upload", { method: "POST", credentials: "same-origin", body: fd });
      const uj = await up.json();
      if (!up.ok) throw new Error(uj.error || "Upload failed");
      await orderAction("add_proof", { file_url: uj.url, note: proofNote.trim() || undefined, kind: proofKind });
      setProofNote("");
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setProofBusy(false);
    }
  }

  async function handleProofNote() {
    if (!proofNote.trim()) { toast.error("Write a proof note (or upload a file)"); return; }
    await orderAction("add_proof", { note: proofNote.trim(), kind: proofKind });
    setProofNote("");
  }

  // Accounts Info Submit: deliver ONE unit from the form. The server
  // validates the required fields; the form clears for the next unit.
  async function handleSubmitUnit() {
      const missing = DELIVERY_UNIT_FIELDS.filter((f) => f.required && !(unitForm[f.key] || "").trim());
      if (missing.length > 0) {
          toast.error(`Please fill the required fields: ${missing.map((f) => f.label).join(", ")}`);
          return;
      }
      setIsSubmittingUnit(true);
      try {
          const res = await fetch(`/api/orders/${order.id}`, {
            method: "POST",
            credentials: "same-origin",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "submit_unit", unit: unitForm }),
          });
          const json = await res.json();
          if (!res.ok) throw new Error(json.error || "Submission failed");
          if (json.order?.status) setStatus(json.order.status);
          setUnitForm(emptyUnitForm());
          toast.success("Account submitted — delivered to the buyer");
          await loadDetail();
      } catch (e: any) {
          toast.error("Failed to submit: " + e.message);
      } finally {
          setIsSubmittingUnit(false);
      }
  }

  // Bulk delivery template: a CSV whose header row is exactly the
  // Accounts Info field labels — fill one row per account, upload it
  // back, and every row becomes a delivered unit.
  function downloadBulkTemplate() {
      const header = DELIVERY_UNIT_FIELDS.map((f) => csvEscape(f.label)).join(",");
      const sample = DELIVERY_UNIT_FIELDS.map((f) => {
          if (f.key === "login_account") return "account@example.com";
          if (f.key === "login_password") return "password123";
          if (f.key === "two_factor_code") return "2FASECRET";
          if (f.key === "cookies") return "cookie-data";
          return "";
      }).join(",");
      const blob = new Blob([`${header}\n${sample}\n`], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "bulk-delivery-form-template.csv";
      a.click();
      URL.revokeObjectURL(url);
  }

  async function handleBulkUpload(file: File | null) {
      if (!file) return;
      setBulkBusy(true);
      try {
          const rows = parseCsv(await file.text());
          if (rows.length < 2) throw new Error("The file has no account rows — fill the template and upload it again");
          const header = rows[0].map((h) => h.trim().toLowerCase());
          const keyFor = (h: string) =>
              DELIVERY_UNIT_FIELDS.find((f) => f.label.toLowerCase() === h || f.key === h)?.key || null;
          const units: DeliveryUnit[] = [];
          for (const row of rows.slice(1)) {
              const unit: DeliveryUnit = {};
              header.forEach((h, i) => {
                  const key = keyFor(h);
                  if (key) unit[key] = (row[i] || "").trim();
              });
              if (Object.values(unit).some((v) => v !== "")) units.push(unit);
          }
          if (units.length === 0) throw new Error("No account rows found in the file");
          const res = await fetch(`/api/orders/${order.id}`, {
            method: "POST",
            credentials: "same-origin",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "submit_units_bulk", units }),
          });
          const json = await res.json();
          if (!res.ok) throw new Error(json.error || "Bulk submission failed");
          if (json.order?.status) setStatus(json.order.status);
          toast.success(`${units.length} account(s) submitted — delivered to the buyer`);
          await loadDetail();
      } catch (e: any) {
          toast.error("Bulk upload failed: " + e.message);
      } finally {
          setBulkBusy(false);
      }
  }

  const handleChatNow = () => {
      if (buyerUsername) {
          lsSet("selectedUserChat", buyerUsername);
          // QA3 D5 fix: actually navigate to the Messages tab (the
          // component previously only staged the chat and told the admin
          // to navigate manually). Mirrors AdminCustomers' pattern.
          if (setActiveTab) {
              setActiveTab("messages");
          } else {
              toast.success("User selected for chat! Please navigate to the Messages tab.");
          }
      }
  };

  const exceededHoursVal = order.created_at 
    ? (new Date().getTime() - new Date(order.created_at).getTime()) / (1000 * 60 * 60)
    : 0;
  const exceededHours = exceededHoursVal.toFixed(2);
  const showWarning = exceededHoursVal > 24;

  const orderIdShort = orderCode(order.id) || "N/A";
  const orderDate = order.created_at ? new Date(order.created_at).toLocaleString() : "N/A";

  return (
    <div className="min-h-screen w-full bg-[#F8FAFC] pb-24 overflow-y-auto">
      {/* Breadcrumb Header */}
      <div className="px-4 md:px-10 py-6 flex items-center justify-between bg-white border-b border-slate-200 sticky top-0 z-40 shadow-sm backdrop-blur-md bg-white/90">
        <div className="flex items-center gap-3 text-slate-500 text-[11px] font-semibold uppercase tracking-[0.18em]">
          <History size={14} className="text-primary-600" /> 
          <span>Sold Orders</span>
          <ChevronRight size={14} /> 
          <span className="text-slate-900">Order Detail</span>
        </div>
        <button 
          onClick={onBack} 
          className="btn-secondary flex items-center gap-2 px-5 py-2.5 rounded-xl text-[11px] font-bold uppercase tracking-wider"
        >
          Back to Orders
        </button>
      </div>

      <div className="max-w-[1300px] mx-auto p-4 md:p-10 space-y-6 md:space-y-10">
        <div className="flex items-center justify-between">
            <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">Order Details</h2>
            <div className="flex items-center gap-4">
                <span className="w-3 h-3 rounded-full bg-emerald-500 shadow-[0_0_10px_rgba(16,185,129,0.4)]" />
                <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Entry Secured</span>
            </div>
        </div>

        {/* Modernized Stepper */}
        <div className="panel p-5 md:p-10 overflow-hidden relative">
          <div className="relative flex justify-between items-center max-w-5xl mx-auto px-4">
            <div className="absolute top-[22px] left-0 right-0 h-[4px] bg-slate-100 rounded-full" />
            <div 
              className="absolute top-[22px] left-0 h-[4px] bg-primary-500/60 transition-all duration-1000 ease-in-out rounded-full shadow-[0_0_15px_rgba(29,191,115,0.4)]" 
              style={{ width: `${((currentStep - 1) / (STEPS.length - 1)) * 100}%` }}
            />
            
            {STEPS.map((step, idx) => (
              <div key={step.id} className="relative z-10 flex flex-col items-center group">
                <div className={`w-12 h-12 rounded-2xl flex items-center justify-center text-sm font-black border-4 transition-all duration-500 ${
                  idx + 1 <= currentStep 
                  ? "bg-gradient-to-br from-primary-500 to-teal-500 border-primary-100 text-white scale-110 shadow-lg shadow-primary-600/20" 
                  : "bg-white border-slate-100 text-slate-300 group-hover:border-primary-200 group-hover:text-primary-600"
                }`}>
                  {idx + 1 <= currentStep && idx + 1 < STEPS.length ? (
                    <CheckCircle size={20} />
                  ) : (
                    step.id
                  )}
                </div>
                <span className={`mt-5 text-[10px] font-black uppercase tracking-[0.2em] text-center max-w-[100px] leading-tight transition-colors ${
                  idx + 1 <= currentStep ? "text-slate-900" : "text-slate-400"
                }`}>
                  {step.label}
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* Registry Summary Card */}
        <div className="panel overflow-hidden">
          <div className="p-4 md:p-8 border-b border-slate-100 flex flex-wrap items-center justify-between gap-6 bg-slate-50/30">
            <div className="flex items-center gap-6">
                <div className="flex items-center gap-3 text-base font-bold text-slate-900 tracking-tight">
                    <Package size={22} className="text-primary-600" />
                    ID {orderIdShort}
                </div>
                {showWarning && (
                  <div className="bg-red-50 text-red-600 px-4 py-2 rounded-xl text-[10px] font-black flex items-center gap-2 uppercase tracking-widest border border-red-100">
                      <Clock size={14} /> Priority Warning: {exceededHours}h Delay
                  </div>
                )}
            </div>
            <div className="flex flex-wrap items-center gap-3 md:gap-8 text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                <span className="flex items-center gap-2">Timestamp <span className="text-slate-900">{orderDate}</span></span>
                <span className={`px-4 py-2 rounded-full border ${
                   status === 'Completed' ? 'bg-emerald-50 text-emerald-600 border-emerald-100' :
                   status === 'Canceled' ? 'bg-red-50 text-red-600 border-red-100' :
                   'bg-amber-50 text-amber-600 border-amber-100'
                }`}>{status}</span>
            </div>
          </div>

          <div className="p-4 md:p-10">
            <div className="flex flex-wrap items-center justify-between bg-slate-50/70 p-4 md:p-8 rounded-[1.25rem] border border-slate-900/[0.06]">
                <div className="flex flex-wrap items-center gap-4 md:gap-8">
                    <div className="w-20 h-20 rounded-2xl overflow-hidden bg-gradient-to-br from-primary-500 to-teal-500 border-4 border-white shadow-card flex items-center justify-center shrink-0">
                        <span className="text-white font-bold text-3xl">{buyerName.charAt(0).toUpperCase()}</span>
                    </div>
                    <div>
                        <div className="text-[10px] font-semibold text-slate-500 uppercase tracking-[0.22em] mb-1">Buyer</div>
                        <h4 className="text-2xl font-bold text-slate-900 tracking-tight">{buyerName}</h4>
                    </div>
                    <div className="flex flex-wrap gap-3 md:ml-10">
                        <button onClick={handleChatNow} className="btn-primary flex items-center gap-2.5 px-5 py-3 rounded-xl text-[11px] font-bold uppercase tracking-wider">
                            <MessageCircle size={16} /> Message Buyer
                        </button>
                        <a href={`mailto:${order.customer_email || ''}`} className="btn-secondary flex items-center gap-2.5 px-5 py-3 rounded-xl text-[11px] font-bold uppercase tracking-wider">
                            <Mail size={16} /> Email Buyer
                        </a>
                        <button onClick={() => setShowCancelModal(true)} className="flex items-center gap-2.5 px-5 py-3 bg-white border border-red-200 text-red-600 rounded-xl text-[11px] font-bold uppercase tracking-wider hover:bg-red-50 hover:border-red-300 transition-colors">
                            <XCircle size={16} /> Cancel Order
                        </button>
                    </div>
                </div>
            </div>

            <div className="mt-8 md:mt-12 grid grid-cols-12 gap-6 lg:gap-10">
                <div className="col-span-12 lg:col-span-8 space-y-6">
                    <h3 className="text-[15px] font-semibold text-slate-900 tracking-tight mb-6 flex items-center gap-3">
                        <div className="w-2 h-2 rounded-full bg-primary-500/50" />
                        Order Information
                    </h3>
                    
                    <div className="grid grid-cols-2 gap-4 md:gap-8">
                        <div className="space-y-6">
                            <MetadataItem label="Category" value={product?.game || product?.category || "N/A"} />
                            <MetadataItem label="Product" value={product?.title || "N/A"} />
                        </div>
                        <div className="space-y-6">
                            <MetadataItem label="Buyer" value={buyerName} />
                            <MetadataItem label="Buyer Email" value={order?.customer_email || "N/A"} />
                        </div>
                    </div>

                    <div className="pt-10">
                        <div className="text-[10px] font-semibold text-slate-500 uppercase tracking-[0.22em] mb-6">Operational Actions</div>
                        <div className="flex gap-4 flex-wrap items-start">
                            {status === "New Order" && (
                                <>
                                    <button
                                        onClick={() => setShowStartModal(true)}
                                        disabled={loading}
                                        className="btn-primary px-10 py-4 rounded-xl text-[12px] font-black uppercase tracking-[0.18em] disabled:opacity-50 flex items-center gap-3"
                                    >
                                        <Play size={16} /> Start Trading
                                    </button>
                                    {d?.payment_status === "pending_verification" ? (
                                        <p className="text-[12px] font-bold text-blue-600 bg-blue-50 border border-blue-100 rounded-2xl px-5 py-4 flex-1 min-w-[260px]">
                                            A payment is waiting for verification — approve or reject it in the Payment Verification tab. You can start trading now; delivery unlocks on approval.
                                        </p>
                                    ) : d?.payment_status === "paid" || Number(d?.total_price ?? order?.total_price ?? 0) === 0 ? (
                                        <p className="text-[12px] font-bold text-slate-500 bg-slate-50 border border-slate-100 rounded-2xl px-5 py-4 flex-1 min-w-[260px]">
                                            Start trading to accept this order and move it to Preparing — the Accounts Info delivery form opens there.
                                        </p>
                                    ) : (
                                        <p className="text-[12px] font-bold text-amber-600 bg-amber-50 border border-amber-100 rounded-2xl px-5 py-4 flex-1 min-w-[260px]">
                                            The buyer has not paid yet. You can start trading now to prepare the order — delivery unlocks as soon as the payment is verified.
                                        </p>
                                    )}
                                </>
                            )}
                            {status !== "New Order" && d?.payment_status === "pending_verification" && (
                                <p className="text-[12px] font-bold text-blue-600 bg-blue-50 border border-blue-100 rounded-2xl px-5 py-4">
                                    A payment is waiting for verification — approve or reject it in the Payment Verification tab. Delivery starts automatically on approval.
                                </p>
                            )}
                            {status === "PREPARING" && (settledForDelivery ? (
                                <p className="text-[12px] font-bold text-slate-500 bg-slate-50 border border-slate-100 rounded-2xl px-5 py-4">
                                    {isService
                                        ? "Paid and in escrow. Post progress below and complete the service with a proof."
                                        : "Paid and in escrow. Fill in the Accounts Info form below and Submit each account — or add inventory stock for this product and it will auto-deliver on the next payment."}
                                </p>
                            ) : (
                                <p className="text-[12px] font-bold text-amber-600 bg-amber-50 border border-amber-100 rounded-2xl px-5 py-4">
                                    Waiting for payment — trading has started, and the delivery form unlocks as soon as the buyer's payment is verified.
                                </p>
                            ))}
                            {status === "Delivering" && (
                                <>
                                    <button
                                        onClick={() => orderAction("complete")}
                                        disabled={loading}
                                        className="px-8 py-3.5 bg-emerald-600 text-white rounded-xl text-[11px] font-bold uppercase tracking-[0.18em] shadow-lg shadow-emerald-600/25 hover:bg-emerald-700 hover:-translate-y-px transition-all disabled:opacity-50"
                                    >
                                        COMPLETE ORDER — RELEASE ESCROW
                                    </button>
                                    {deliveredQty < orderQty && (
                                        <p className="text-[12px] font-bold text-slate-500 bg-slate-50 border border-slate-100 rounded-2xl px-5 py-4 flex-1 min-w-[260px]">
                                            {deliveredQty} of {orderQty} unit(s) delivered — submit the remaining account(s) in the Accounts Info form below.
                                        </p>
                                    )}
                                </>
                            )}
                            {status === "Completed" && (
                                <p className="text-[12px] font-bold text-emerald-600 bg-emerald-50 border border-emerald-100 rounded-2xl px-5 py-4">
                                    Order completed — escrow released. The delivered account information stays available below.
                                </p>
                            )}
                            {(status === "Canceled" || status === "Refunded") && (
                                <p className="text-[12px] font-bold text-slate-500 bg-slate-50 border border-slate-100 rounded-2xl px-5 py-4">
                                    This order is {status.toLowerCase()} and closed — no further actions are available.
                                </p>
                            )}
                            {status === "Disputed" && (
                                <>
                                    <button onClick={() => orderAction("resolve_dispute", { resolution: "refunded" })} disabled={loading} className="px-6 py-3.5 bg-violet-600 text-white rounded-xl text-[11px] font-bold uppercase tracking-[0.14em] hover:bg-violet-700 transition-colors disabled:opacity-50">REFUND TO WALLET</button>
                                    <button onClick={() => orderAction("resolve_dispute", { resolution: "replaced" })} disabled={loading} className="btn-primary px-6 py-3.5 rounded-xl text-[11px] font-bold uppercase tracking-[0.14em]">REPLACE FROM STOCK</button>
                                    <button onClick={() => orderAction("resolve_dispute", { resolution: "rejected" })} disabled={loading} className="btn-secondary px-6 py-3.5 rounded-xl text-[11px] font-bold uppercase tracking-[0.14em]">REJECT DISPUTE</button>
                                </>
                            )}
                        </div>
                        {status === "Disputed" && disputeReason && (
                            <p className="mt-4 text-[12px] font-bold text-red-600 bg-red-50 border border-red-100 rounded-2xl px-5 py-4">Buyer dispute: {disputeReason}</p>
                        )}
                    </div>
                </div>

                {/* Registry Info Sidebar */}
                <div className="col-span-12 lg:col-span-4 bg-slate-50/70 p-5 md:p-8 rounded-[1.5rem] border border-slate-900/[0.06] h-fit">
                    <h3 className="text-[15px] font-semibold text-slate-900 tracking-tight mb-6">Financial Ledger</h3>
                    <div className="space-y-6">
                        <LedgerItem label="Order Total (one canonical field)" value={`$${Number(order?.total_price || 0).toFixed(2)}`} />
                        <LedgerItem label="Quantity" value={`${order?.quantity || 1} unit(s)`} />
                        {d?.variant_label && <LedgerItem label="Variant" value={d.variant_label} />}
                        {d?.coupon_code && <LedgerItem label={`Coupon ${d.coupon_code}`} value={`-$${Number(d.discount_amount || 0).toFixed(2)}`} />}
                        {order?.service_fee != null && <LedgerItem label="Service fee (as charged)" value={`$${Number(order.service_fee).toFixed(2)}`} />}
                        <LedgerItem label="Payment" value={`${d?.payment_status || "unpaid"}${d?.payment_method ? ` · ${d.payment_method}` : ""}`} />
                        <LedgerItem label="Escrow" value={d?.escrow_state || "pending_payment"} />
                        {product?.delivery_eta_hours != null && (
                            <LedgerItem label="Delivery ETA" value={`${product.delivery_eta_hours}h from order`} />
                        )}
                        {d?.delivered_at && (
                            <LedgerItem label="Delivered" value={new Date(d.delivered_at).toLocaleString()} />
                        )}
                        <div className="pt-6 mt-6 border-t border-slate-200">
                             <div className="flex justify-between items-center">
                                  <span className="text-[11px] font-bold text-slate-900 uppercase tracking-wide">Buyer Paid</span>
                                  <span className="text-2xl font-bold text-primary-700 tracking-tight">${Number(order?.total_price || 0).toFixed(2)}</span>
                             </div>
                        </div>
                    </div>
                </div>
            </div>

            {/* Service intake — buyer-provided details (fulfilment types) */}
            {intakeEntries.length > 0 && (
            <div className="mt-10 bg-primary-50 p-6 sm:p-8 rounded-[1.5rem] border border-primary-200">
                <h3 className="text-[12px] font-black text-slate-900 uppercase tracking-widest italic mb-2 flex items-center gap-2">
                    <Package size={14} className="text-primary-700" /> Service Intake — Details Provided by the Buyer
                </h3>
                <p className="text-[11px] font-bold text-slate-400 mb-5">Collected at checkout, before payment. Perform the service using exactly these details — the buyer confirmed them at checkout.</p>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-x-10 gap-y-4">
                    {intakeEntries.map(([k, v]) => (
                        <div key={k} className="bg-white border border-slate-200 rounded-2xl px-5 py-4">
                            <div className="text-[10px] font-black text-slate-400 uppercase tracking-[0.2em] mb-1">{humanizeKey(k)}</div>
                            <div className="text-[14px] font-black text-slate-900 break-all">{v}</div>
                        </div>
                    ))}
                </div>
            </div>
            )}

            {/* Fulfilment workspace: progress, proofs, service completion, partial delivery */}
            {d?.payment_status === "paid" && !orderClosed && (
            <div className="mt-8 md:mt-12 grid grid-cols-12 gap-6 lg:gap-10">
                <div className="col-span-12 lg:col-span-6 bg-slate-50/60 p-5 md:p-8 rounded-[2rem] border border-slate-900/[0.06] shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-6">
                    <h3 className="text-[12px] font-black text-slate-900 uppercase tracking-widest italic">Fulfilment</h3>
                    <LedgerItem label="Delivered" value={`${deliveredQty} of ${orderQty} unit(s)`} />
                    {status !== "Disputed" && (
                    <div>
                        <div className="text-[10px] font-black text-slate-400 uppercase tracking-[0.3em] mb-3">Progress Update (visible to the buyer)</div>
                        <textarea
                            value={progressNote}
                            onChange={(e) => setProgressNote(e.target.value)}
                            rows={3}
                            placeholder="e.g. Started the boost — currently Diamond II, on track for tonight…"
                            className="w-full bg-white border border-slate-200 rounded-2xl px-5 py-4 text-[13px] font-medium outline-none focus:border-primary-400 transition-all resize-none"
                        />
                        <button
                            onClick={async () => { if (!progressNote.trim()) { toast.error("Write a progress note first"); return; } await orderAction("progress", { note: progressNote.trim() }); setProgressNote(""); }}
                            disabled={loading}
                            className="btn-primary mt-3 px-8 py-3 rounded-xl text-[10px] font-black uppercase tracking-widest disabled:opacity-50"
                        >
                            Post Progress Update
                        </button>
                    </div>
                    )}
                    {!isService && deliveredQty < orderQty && ["PREPARING", "Delivering"].includes(status) && (
                    <div>
                        <div className="text-[10px] font-black text-slate-400 uppercase tracking-[0.3em] mb-3">Deliver More Units (from inventory)</div>
                        <div className="flex gap-3">
                            <input
                                type="number" min={1} max={orderQty - deliveredQty} value={deliverUnits}
                                onChange={(e) => setDeliverUnits(e.target.value)}
                                className="w-24 bg-white border border-slate-200 rounded-xl px-4 py-3 text-[13px] font-bold outline-none"
                            />
                            <button
                                onClick={() => orderAction("deliver_units", { units: Number(deliverUnits) || 1 })}
                                disabled={loading}
                                className="btn-primary px-6 py-3 rounded-xl text-[10px] font-black uppercase tracking-widest disabled:opacity-50"
                            >
                                Deliver Units
                            </button>
                        </div>
                    </div>
                    )}
                    {isPartial && (
                    <div>
                        <div className="text-[10px] font-black text-slate-400 uppercase tracking-[0.3em] mb-3">Partial Delivery</div>
                        <button
                            onClick={() => { if (confirm(`Cancel the remaining ${orderQty - deliveredQty} unit(s) and refund the buyer pro-rata to their wallet? The delivered part stays sold.`)) orderAction("cancel_remainder"); }}
                            disabled={loading}
                            className="px-6 py-3 bg-white border border-red-200 text-red-600 rounded-xl text-[10px] font-black uppercase tracking-widest hover:bg-red-50 transition-all disabled:opacity-50"
                        >
                            Cancel Remainder — Pro-Rated Refund
                        </button>
                    </div>
                    )}
                    {isService && status === "PREPARING" && (
                    <div>
                        <div className="text-[10px] font-black text-slate-400 uppercase tracking-[0.3em] mb-3">Complete the Service</div>
                        <p className="text-[11px] font-bold text-slate-400 mb-3">Delivery requires at least one completion proof (attach one on the right, or write the completion note here). The order then waits for the buyer's confirmation, like any delivery.</p>
                        <input
                            value={completionNote}
                            onChange={(e) => setCompletionNote(e.target.value)}
                            placeholder="Completion note (optional if a proof is attached)"
                            className="w-full bg-white border border-slate-200 rounded-xl px-4 py-3 text-[13px] font-bold outline-none mb-3"
                        />
                        <button
                            onClick={async () => { await orderAction("deliver_service", { note: completionNote.trim() || undefined }); setCompletionNote(""); }}
                            disabled={loading}
                            className="px-8 py-3.5 bg-emerald-600 text-white rounded-xl text-[10px] font-black uppercase tracking-widest hover:bg-emerald-700 transition-all disabled:opacity-50"
                        >
                            Mark Service Complete &amp; Deliver
                        </button>
                    </div>
                    )}
                </div>
                <div className="col-span-12 lg:col-span-6 bg-slate-50/60 p-5 md:p-8 rounded-[2rem] border border-slate-900/[0.06] shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-5">
                    <h3 className="text-[12px] font-black text-slate-900 uppercase tracking-widest italic">Delivery Proofs</h3>
                    {proofs.length === 0 && <p className="text-[12px] font-bold text-slate-400">No proofs attached yet.</p>}
                    <div className="space-y-3">
                        {proofs.map((p) => (
                            <div key={p.id} className="bg-white border border-slate-200 rounded-2xl px-5 py-4 flex items-start justify-between gap-4">
                                <div>
                                    <p className="text-[13px] font-black text-slate-900">{p.kind === "completion" ? "Completion proof" : "Progress proof"}</p>
                                    {p.note && <p className="text-[12px] font-medium text-slate-500 mt-0.5">{p.note}</p>}
                                    {p.file_url && <a href={p.file_url} target="_blank" rel="noreferrer" className="text-[11px] font-black text-primary-700 uppercase tracking-widest hover:underline">View file</a>}
                                </div>
                                <span className="text-[11px] font-bold text-slate-400 shrink-0">{new Date(p.created_at).toLocaleString()}</span>
                            </div>
                        ))}
                    </div>
                    <div className="pt-2 space-y-3">
                        <div className="flex gap-3">
                            <select value={proofKind} onChange={(e) => setProofKind(e.target.value)} className="bg-white border border-slate-200 rounded-xl px-3 py-3 text-[12px] font-bold outline-none">
                                <option value="completion">Completion</option>
                                <option value="progress">Progress</option>
                            </select>
                            <input
                                value={proofNote}
                                onChange={(e) => setProofNote(e.target.value)}
                                placeholder="Proof note (a written note alone counts as proof)"
                                className="flex-1 bg-white border border-slate-200 rounded-xl px-4 py-3 text-[13px] font-medium outline-none"
                            />
                        </div>
                        <div className="flex gap-3">
                            <label className={`btn-primary px-6 py-3 rounded-xl text-[10px] font-black uppercase tracking-widest flex items-center gap-2 ${proofBusy ? "opacity-50 pointer-events-none" : "cursor-pointer"}`}>
                                <Upload size={14} /> {proofBusy ? "Uploading…" : "Upload Proof File"}
                                <input
                                    type="file"
                                    accept="image/png,image/jpeg,image/webp,image/gif,application/pdf,text/plain"
                                    className="hidden"
                                    onChange={(e) => { handleProofUpload(e.target.files?.[0] || null); e.target.value = ""; }}
                                />
                            </label>
                            <button onClick={handleProofNote} disabled={loading} className="px-6 py-3 bg-white border border-slate-200 text-slate-600 rounded-xl text-[10px] font-black uppercase tracking-widest hover:bg-slate-50 transition-all disabled:opacity-50">
                                Attach Note as Proof
                            </button>
                        </div>
                    </div>
                </div>
            </div>
            )}

            {/* Internal remarks + audit timeline (P1) */}
            <div className="mt-8 md:mt-12 grid grid-cols-12 gap-6 lg:gap-10">
                <div className="col-span-12 lg:col-span-6 bg-slate-50/60 p-5 md:p-8 rounded-[2rem] border border-slate-900/[0.06] shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
                    <h3 className="text-[12px] font-black text-slate-900 uppercase tracking-widest italic mb-4">Internal Remarks</h3>
                    <p className="text-[11px] font-bold text-slate-400 mb-4">Visible to the store team only — never shown to the buyer. The orders list filter searches this text.</p>
                    <textarea
                        value={remarks}
                        onChange={(e) => setRemarks(e.target.value)}
                        rows={4}
                        placeholder="e.g. Buyer asked for EU region; supplier restock pending…"
                        className="w-full bg-white border border-slate-200 rounded-2xl px-5 py-4 text-[13px] font-medium outline-none focus:border-primary-400 transition-all resize-none"
                    />
                    <button
                        onClick={saveRemarks}
                        disabled={savingRemarks}
                        className="btn-primary mt-4 px-8 py-3 rounded-xl text-[10px] font-black uppercase tracking-widest disabled:opacity-50"
                    >
                        {savingRemarks ? "Saving…" : "Save Remarks"}
                    </button>
                </div>
                <div className="col-span-12 lg:col-span-6 bg-slate-50/60 p-5 md:p-8 rounded-[2rem] border border-slate-900/[0.06] shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
                    <h3 className="text-[12px] font-black text-slate-900 uppercase tracking-widest italic mb-6 flex items-center gap-2">
                        <Activity size={14} className="text-primary-600" /> Order Timeline
                    </h3>
                    <OrderTimeline order={d} />
                </div>
            </div>

            {/* Accounts Info delivery workspace — the seller desk flow:
                Submit delivers one account unit at a time; Confirm
                Delivered signs off once every unit is in. Service
                orders complete via proof instead (fulfilment workspace). */}
            {!isService && (["PREPARING", "Delivering", "Disputed", "Completed"].includes(status) || deliveryUnits.length > 0) && (
            <div className="mt-16">
                <div className="bg-white rounded-[2.5rem] border border-slate-200/60 shadow-[0_8px_30px_rgb(0,0,0,0.02)] overflow-hidden">
                    <div className="bg-gradient-to-r from-primary-700 via-primary-600 to-teal-600 px-6 md:px-10 py-6 flex justify-between items-center text-white">
                        <div className="flex items-center gap-4">
                            <Zap size={18} className="text-white" />
                            <h3 className="text-[13px] font-black uppercase tracking-[0.2em] italic">Accounts Info</h3>
                        </div>
                        <div className="px-3 py-1 bg-white/10 rounded-lg text-[9px] font-black uppercase tracking-widest text-white/70">SECURE DELIVERY</div>
                    </div>

                    {!settledForDelivery ? (
                        <div className="p-6 md:p-10">
                            <p className="text-[12px] font-bold text-amber-600 bg-amber-50 border border-amber-100 rounded-2xl px-5 py-4">
                                Waiting for payment — the Accounts Info form unlocks as soon as the buyer's payment is verified. No account information can be delivered before then.
                            </p>
                        </div>
                    ) : (
                    <div className="p-6 md:p-10 space-y-10">
                        {deliveryUnits.length > 0 && (
                            <div className="flex flex-wrap gap-3">
                                <button onClick={() => setShowUnitsModal(true)} className="flex items-center gap-2.5 px-5 py-3 bg-white border border-slate-200 text-slate-700 rounded-xl text-[11px] font-bold uppercase tracking-wider hover:bg-slate-50 transition-colors">
                                    <Eye size={15} /> View Delivery Account Information
                                </button>
                                <button
                                    onClick={() => { if (confirm("Re-send the delivered account information to the buyer?")) orderAction("resend_delivery"); }}
                                    disabled={loading}
                                    className="flex items-center gap-2.5 px-5 py-3 bg-white border border-slate-200 text-slate-700 rounded-xl text-[11px] font-bold uppercase tracking-wider hover:bg-slate-50 transition-colors disabled:opacity-50"
                                >
                                    <Send size={15} /> Resend Order
                                </button>
                            </div>
                        )}

                        {["PREPARING", "Delivering", "Disputed"].includes(status) && deliveredQty < orderQty && (
                            <>
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-6 md:gap-8">
                                    {DELIVERY_UNIT_FIELDS.map((f) => (
                                        <FormInput
                                            key={f.key}
                                            label={f.label}
                                            value={unitForm[f.key] || ""}
                                            onChange={(v: string) => setUnitForm((prev) => ({ ...prev, [f.key]: v }))}
                                            required={!!f.required}
                                            placeholder={f.placeholder || ""}
                                        />
                                    ))}
                                </div>
                                <div className="flex flex-wrap items-center gap-4">
                                    <button
                                        onClick={handleSubmitUnit}
                                        disabled={isSubmittingUnit}
                                        className="btn-primary px-10 py-4 rounded-2xl font-black text-[12px] uppercase tracking-[0.25em] disabled:opacity-50 flex items-center gap-3"
                                    >
                                        {isSubmittingUnit ? <Loader2 size={18} className="animate-spin" /> : <>Submit <ArrowRight size={16} /></>}
                                    </button>
                                    <span className="text-[11px] font-bold text-slate-400">
                                        Submitting delivers account {deliveredQty + 1} of {orderQty} to the buyer immediately.
                                    </span>
                                </div>
                                <div className="flex flex-wrap gap-3 pt-2 border-t border-slate-100">
                                    <button onClick={downloadBulkTemplate} className="flex items-center gap-2.5 px-5 py-3 mt-4 bg-white border border-amber-200 text-amber-600 rounded-xl text-[11px] font-bold uppercase tracking-wider hover:bg-amber-50 transition-colors">
                                        <Download size={15} /> Download Bulk Delivery Form Template
                                    </button>
                                    <label className={`flex items-center gap-2.5 px-5 py-3 mt-4 bg-white border border-slate-200 text-slate-700 rounded-xl text-[11px] font-bold uppercase tracking-wider hover:bg-slate-50 transition-colors ${bulkBusy ? "opacity-50 pointer-events-none" : "cursor-pointer"}`}>
                                        <Upload size={15} /> {bulkBusy ? "Uploading…" : "Upload Filled Form (CSV)"}
                                        <input
                                            type="file"
                                            accept=".csv,text/csv"
                                            className="hidden"
                                            onChange={(e) => { handleBulkUpload(e.target.files?.[0] || null); e.target.value = ""; }}
                                        />
                                    </label>
                                </div>
                            </>
                        )}

                        {["PREPARING", "Delivering"].includes(status) && (
                            <div className="flex flex-wrap justify-end items-center gap-4 pt-2 border-t border-slate-100">
                                {deliveryConfirmedAt ? (
                                    <span className="px-5 py-3.5 bg-emerald-50 border border-emerald-200 text-emerald-700 rounded-xl text-[11px] font-black uppercase tracking-[0.14em] flex items-center gap-2">
                                        <CheckCircle size={15} /> Delivery Confirmed — {new Date(deliveryConfirmedAt).toLocaleString()}
                                    </span>
                                ) : (
                                    <button
                                        onClick={() => orderAction("confirm_delivered")}
                                        disabled={loading || deliveredQty < orderQty}
                                        title={deliveredQty < orderQty ? "Submit every account first" : "Confirm the delivery"}
                                        className="btn-primary px-10 py-4 rounded-2xl font-black text-[12px] uppercase tracking-[0.25em] disabled:opacity-40 flex items-center gap-3"
                                    >
                                        {loading ? <Loader2 size={18} className="animate-spin" /> : "Confirm Delivered"}
                                    </button>
                                )}
                            </div>
                        )}

                        <div>
                            <div className="flex items-baseline justify-between mb-3">
                                <span className="text-[13px] font-black text-slate-900">Trading Status {deliveredQty}/{orderQty} delivered</span>
                                {deliveryConfirmedAt && <span className="text-[10px] font-black uppercase tracking-widest text-emerald-600">Confirmed</span>}
                            </div>
                            <div className="h-2.5 bg-slate-900/[0.07] rounded-full overflow-hidden">
                                <div
                                    className="h-full bg-gradient-to-r from-primary-500 to-teal-400 rounded-full transition-all duration-700"
                                    style={{ width: `${orderQty > 0 ? Math.min(100, (deliveredQty / orderQty) * 100) : 0}%` }}
                                />
                            </div>
                        </div>
                    </div>
                    )}
                </div>
            </div>
            )}
          </div>
        </div>
      </div>

      {/* Start Trading Confirm Modal — the seller accepts the order
          and it moves to Preparing. */}
      {showStartModal && (
          <div className="fixed inset-0 z-[2000] flex items-center justify-center p-4">
              <div className="fixed inset-0 bg-black/40" onClick={() => setShowStartModal(false)} />
              <div className="relative bg-white w-full max-w-[450px] rounded-3xl shadow-2xl overflow-hidden border border-slate-100">
                  <div className="bg-gradient-to-r from-primary-700 via-primary-600 to-teal-600 px-6 py-4 flex justify-between items-center text-white text-[11px] font-black uppercase tracking-widest">
                      <span className="flex items-center gap-2"><Play size={14} className="text-white" /> Confirm</span>
                      <button onClick={() => setShowStartModal(false)} className="hover:text-primary-100 transition-colors"><X size={18} /></button>
                  </div>
                  <div className="p-10">
                      <p className="text-[15px] font-bold text-slate-900 mb-2">Whether to confirm?</p>
                      <p className="text-[12px] text-slate-500 mb-10 font-medium leading-relaxed">
                          Start trading on this order — its status changes to <span className="font-black text-slate-700">Preparing</span> and the buyer is notified.
                          {d?.payment_status !== "paid" && Number(d?.total_price ?? order?.total_price ?? 0) > 0
                              ? " The buyer has not paid yet: preparing may start, but delivery stays locked until the payment is verified."
                              : " The Accounts Info delivery form opens next."}
                      </p>
                      <div className="flex gap-4">
                          <button onClick={() => setShowStartModal(false)} className="flex-1 py-4 bg-red-600 text-white rounded-2xl text-[11px] font-black uppercase tracking-widest shadow-xl shadow-red-500/20 hover:bg-red-700 transition-all">Cancel</button>
                          <button
                            onClick={() => orderAction("start_trading")}
                            disabled={loading}
                            className="btn-primary flex-1 py-4 rounded-2xl text-[11px] font-black uppercase tracking-widest flex items-center justify-center gap-2"
                          >
                              {loading ? <Loader2 size={16} className="animate-spin" /> : "Confirm"}
                          </button>
                      </div>
                  </div>
              </div>
          </div>
      )}

      {/* View Delivery Account Information — the batch table of every
          account unit delivered on this order. */}
      {showUnitsModal && (
          <div className="fixed inset-0 z-[2000] flex items-center justify-center p-4">
              <div className="fixed inset-0 bg-black/40" onClick={() => setShowUnitsModal(false)} />
              <div className="relative bg-white w-full max-w-[860px] rounded-3xl shadow-2xl overflow-hidden border border-slate-100 max-h-[88vh] flex flex-col">
                  <div className="bg-gradient-to-r from-primary-700 via-primary-600 to-teal-600 px-6 py-4 flex justify-between items-center text-white text-[11px] font-black uppercase tracking-widest shrink-0">
                      <span className="flex items-center gap-2"><Eye size={14} className="text-white" /> Delivery Account Information</span>
                      <button onClick={() => setShowUnitsModal(false)} className="hover:text-primary-100 transition-colors"><X size={18} /></button>
                  </div>
                  <div className="p-6 md:p-8 overflow-auto">
                      <h3 className="text-[13px] font-black text-slate-900 mb-1">Batch upload account information for transactions</h3>
                      <p className="text-[11px] font-bold text-slate-400 mb-6">{deliveryUnits.length} account(s) delivered on this order.</p>
                      <div className="overflow-x-auto border border-slate-200 rounded-2xl">
                          <table className="w-full text-left text-[13px]">
                              <thead>
                                  <tr className="bg-slate-50 border-b border-slate-200">
                                      <th className="px-4 py-3 font-black text-slate-500 text-[10px] uppercase tracking-widest">No.</th>
                                      <th className="px-4 py-3 font-black text-slate-500 text-[10px] uppercase tracking-widest">Login Account</th>
                                      <th className="px-4 py-3 font-black text-slate-500 text-[10px] uppercase tracking-widest">Login Password</th>
                                      <th className="px-4 py-3 font-black text-slate-500 text-[10px] uppercase tracking-widest">Secondary Password (Security Answer)</th>
                                  </tr>
                              </thead>
                              <tbody>
                                  {deliveryUnits.map((u, i) => (
                                      <tr key={i} className="border-b border-slate-100 last:border-0">
                                          <td className="px-4 py-3 font-bold text-slate-400">{i + 1}.</td>
                                          <td className="px-4 py-3 font-bold text-slate-900 break-all">{u.login_account || "—"}</td>
                                          <td className="px-4 py-3 font-mono text-slate-700 break-all">{u.login_password || "—"}</td>
                                          <td className="px-4 py-3 font-mono text-slate-700 break-all">{u.secondary_password || "—"}</td>
                                      </tr>
                                  ))}
                              </tbody>
                          </table>
                      </div>
                  </div>
              </div>
          </div>
      )}

      {/* Cancel Order Modal */}
      {showCancelModal && (
          <div className="fixed inset-0 z-[2000] flex items-center justify-center p-4">
              <div className="fixed inset-0 bg-black/40" onClick={() => setShowCancelModal(false)} />
              <div className="relative bg-white w-full max-w-[450px] rounded-3xl shadow-2xl overflow-hidden border border-red-100">
                  <div className="bg-gradient-to-r from-primary-700 via-primary-600 to-teal-600 px-6 py-4 flex justify-between items-center text-white text-[11px] font-black uppercase tracking-widest">
                      <span className="flex items-center gap-2"><XCircle size={14} className="text-white" /> Protocol Termination</span>
                      <button onClick={() => setShowCancelModal(false)} className="hover:text-primary-100 transition-colors"><X size={18} /></button>
                  </div>
                  <div className="p-10 text-center">
                      <div className="w-16 h-16 bg-red-50 text-red-600 rounded-2xl flex items-center justify-center mx-auto mb-6 shadow-inner">
                          <XCircle size={32} />
                      </div>
                      <h3 className="text-lg font-black text-slate-900 mb-2 uppercase italic tracking-tight">Terminate Entry?</h3>
                      <p className="text-[12px] text-slate-500 mb-10 font-bold uppercase tracking-tight leading-relaxed">Are you absolutely certain? {d?.payment_status === "paid" ? "The buyer will be refunded to their store wallet and the order closed." : "This unpaid order will be canceled and its reserved stock restored."}</p>
                      <div className="flex gap-4">
                          <button onClick={() => setShowCancelModal(false)} className="flex-1 py-4 bg-slate-100 text-slate-600 rounded-2xl text-[11px] font-black uppercase tracking-widest hover:bg-slate-200 transition-all">Abort</button>
                          <button
                            onClick={() => orderAction(d?.payment_status === "paid" ? "refund" : "cancel")}
                            disabled={loading}
                            className="flex-1 py-4 bg-red-600 text-white rounded-2xl text-[11px] font-black uppercase tracking-widest shadow-xl shadow-red-500/20 hover:bg-red-700 transition-all flex items-center justify-center gap-2"
                          >
                              {loading ? <Loader2 size={16} className="animate-spin" /> : "TERMINATE"}
                          </button>
                      </div>
                  </div>
              </div>
          </div>
      )}
    </div>
  );
}

