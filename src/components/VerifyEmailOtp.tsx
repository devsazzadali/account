"use client";

import React, { useEffect, useRef, useState } from "react";
import { CheckCircle2, Loader2, MailCheck } from "lucide-react";
import { auth } from "@/src/lib/auth-client";

/**
 * Email verification by code (WS5, 2026-12-05).
 *
 * Neon Auth verifies addresses with a 6-digit code sent by email —
 * there is no link to click. Until now the app had NO screen that
 * accepted the code, so verification could never complete. This
 * component is that screen: it (optionally) sends the code on mount,
 * accepts it, verifies through Neon Auth, and offers resend. Used by
 * the sign-up verify screen and the sign-in "verify first" state.
 */
export function VerifyEmailOtp({
  email,
  autoSend = false,
  onVerified,
}: {
  email: string;
  autoSend?: boolean;
  onVerified?: () => void;
}) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const sentOnce = useRef(false);

  const send = async () => {
    if (!email || sending) return;
    setSending(true);
    setError(null);
    const { error: sendError } = await auth.sendVerificationEmail(email);
    setSending(false);
    if (sendError) {
      setError(`We could not send the code: ${sendError.message}`);
    } else {
      setSent(true);
    }
  };

  useEffect(() => {
    if (autoSend && !sentOnce.current) {
      sentOnce.current = true;
      void send();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoSend, email]);

  const verify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const otp = code.trim();
    if (!/^\d{6}$/.test(otp)) {
      setError("Enter the 6-digit code from the email.");
      return;
    }
    setBusy(true);
    setError(null);
    const { error: verifyError } = await auth.verifyEmailOtp(email, otp);
    setBusy(false);
    if (verifyError) {
      setError(verifyError.message);
      return;
    }
    setDone(true);
    onVerified?.();
  };

  if (done) {
    return (
      <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 flex items-start gap-3 text-left">
        <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
        <p className="text-sm text-emerald-900">
          Email verified. You can now sign in with your password.
        </p>
      </div>
    );
  }

  return (
    <div className="text-left">
      <div className="flex items-start gap-3 mb-3">
        <MailCheck className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
        <p className="text-sm text-slate-600 leading-relaxed">
          {sent
            ? <>We sent a 6-digit code to <span className="font-bold text-slate-900">{email}</span>. Enter it below — it expires in 10 minutes.</>
            : <>Your email address is not verified yet. We will send a 6-digit code to <span className="font-bold text-slate-900">{email}</span>.</>}
        </p>
      </div>
      {error ? (
        <p className="mb-3 text-sm font-semibold text-red-600 bg-red-50 border border-red-100 rounded-xl px-3 py-2">{error}</p>
      ) : null}
      <form onSubmit={verify} className="flex gap-2">
        <input
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/[^0-9]/g, "").slice(0, 6))}
          inputMode="numeric"
          autoComplete="one-time-code"
          placeholder="6-digit code"
          aria-label="Email verification code"
          className="flex-1 min-w-0 h-11 rounded-xl border border-slate-300 px-3 text-center tracking-[0.3em] font-bold text-slate-900 bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/40 focus:border-emerald-500"
        />
        <button
          type="submit"
          disabled={busy}
          className="h-11 px-5 rounded-xl bg-emerald-600 text-white text-sm font-bold hover:bg-emerald-500 disabled:opacity-60 inline-flex items-center gap-2 shrink-0"
        >
          {busy ? <Loader2 size={16} className="animate-spin" /> : null}
          Verify
        </button>
      </form>
      <button
        type="button"
        onClick={send}
        disabled={sending}
        className="mt-3 text-sm font-bold text-emerald-700 hover:text-emerald-600 disabled:opacity-60 underline underline-offset-4"
      >
        {sending ? "Sending…" : sent ? "Resend code" : "Send code"}
      </button>
    </div>
  );
}
