"use client";

import React, { useState, Suspense } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Lock, Loader2, CheckCircle2, AlertCircle } from "lucide-react";
import { auth } from "@/src/lib/auth-client";
import { toast } from "react-hot-toast";
import { useHydrated, FormError, PasswordRules, AuthNoscript } from "@/src/lib/auth-ui";

function ResetForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const hydrated = useHydrated();

  // WS5-F3: validate the link UP FRONT. The old page rendered a
  // live-looking form for missing/bogus tokens and the submit then
  // no-oped with zero feedback. Neon Auth also lands here with an
  // `error` param when it rejects a token before redirecting. Either
  // way the user now gets an explicit "invalid or expired" state with
  // a route to a fresh link — never a dead form.
  const token = searchParams.get("token") || "";
  const linkError = searchParams.get("error");
  const [serverRejected, setServerRejected] = useState(false);
  const linkInvalid = !token || !!linkError || serverRejected;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setFormError(null);
    if (password.length < 8) {
      setFormError("Use at least 8 characters");
      return;
    }
    if (password !== confirm) {
      setFormError("Passwords do not match");
      return;
    }
    setBusy(true);
    try {
      const { error } = await auth.resetPassword({ newPassword: password, token });
      if (error) throw error;
      setDone(true);
      setTimeout(() => router.push("/login"), 2000);
    } catch (err: any) {
      // The server rejected the token itself (expired / already used /
      // bogus): switch to the invalid-link state instead of leaving a
      // live-looking form that will keep failing.
      setServerRejected(true);
      toast.error(err.message || "This reset link is invalid or has expired — request a new one.");
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <div className="text-center">
        <div className="w-16 h-16 bg-emerald-50 border border-emerald-100 rounded-[1.5rem] flex items-center justify-center mx-auto mb-6">
          <CheckCircle2 size={30} className="text-emerald-600" />
        </div>
        <h1 className="text-2xl font-black text-slate-900 mb-3">Password updated</h1>
        <p className="text-sm text-slate-500 font-medium">Redirecting you to sign in…</p>
      </div>
    );
  }

  if (linkInvalid) {
    return (
      <div className="text-center">
        <div className="w-16 h-16 bg-red-50 border border-red-100 rounded-[1.5rem] flex items-center justify-center mx-auto mb-6">
          <AlertCircle size={30} className="text-red-500" />
        </div>
        <h1 className="text-2xl font-black text-slate-900 mb-3">This reset link is invalid or has expired</h1>
        <p className="text-sm text-slate-500 font-medium leading-relaxed mb-8">
          Reset links work once and only for a short time. Request a new one and use it straight away.
        </p>
        <Link
          href="/forgot-password"
          className="block w-full py-4 bg-primary-600 text-white rounded-2xl font-black text-[12px] uppercase tracking-widest hover:bg-primary-700 transition-all"
        >
          Request a new reset link
        </Link>
        <p className="text-[11px] text-slate-400 font-medium mt-6">
          Remembered it after all? <Link href="/login" className="text-primary-600 font-bold">Back to sign in</Link>
        </p>
      </div>
    );
  }

  return (
    <>
      <div className="w-16 h-16 bg-primary-50 border border-primary-100 rounded-[1.5rem] flex items-center justify-center mb-6">
        <Lock size={30} className="text-primary-600" />
      </div>
      <h1 className="text-2xl font-black text-slate-900 mb-2">Set a new password</h1>
      <p className="text-sm text-slate-500 font-medium leading-relaxed mb-8">
        Choose a strong new password for your account.
      </p>
      <AuthNoscript />
      <form onSubmit={submit} className="space-y-4">
        <FormError message={formError} />
        <div>
          <input type="password" autoComplete="new-password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="New password" className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-6 py-4 text-sm font-medium placeholder:text-slate-400 focus:outline-none focus:border-primary-500 focus:ring-4 focus:ring-primary-500/5 transition-all" />
          <div className="mt-2"><PasswordRules /></div>
        </div>
        <input type="password" autoComplete="new-password" required value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder="Repeat new password" className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-6 py-4 text-sm font-medium placeholder:text-slate-400 focus:outline-none focus:border-primary-500 focus:ring-4 focus:ring-primary-500/5 transition-all" />
        <button disabled={!hydrated || busy} className="w-full py-4 bg-primary-600 text-white rounded-2xl font-black text-[12px] uppercase tracking-widest hover:bg-primary-700 transition-all disabled:opacity-50 flex items-center justify-center gap-2">
          {busy ? (
            <>
              <Loader2 size={16} className="animate-spin" /> Updating…
            </>
          ) : !hydrated ? (
            "Loading…"
          ) : (
            "Update Password"
          )}
        </button>
      </form>
      <p className="text-[11px] text-slate-400 font-medium mt-6 text-center">
        Link expired? <Link href="/forgot-password" className="text-primary-600 font-bold">Request a new one</Link>
      </p>
    </>
  );
}

export default function ResetPasswordPage() {
  return (
    <div className="min-h-screen flex items-center justify-center p-6 font-sans">
      <div className="max-w-md w-full bg-white rounded-[2.5rem] shadow-2xl border border-slate-200 p-10">
        <Suspense fallback={null}>
          <ResetForm />
        </Suspense>
      </div>
    </div>
  );
}
