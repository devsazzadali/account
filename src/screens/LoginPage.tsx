"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { User, Lock, ArrowRight, Crown, CheckCircle2, Mail, Globe, Loader2, ShieldCheck } from "lucide-react";
import { motion } from "framer-motion";
import { db } from "../lib/dbclient";
import { auth } from "../lib/auth-client";
import { toast } from "react-hot-toast";
import { lsGet, lsSet } from "@/src/lib/storage";
import { BrandWordmark, BrandTile } from "@/src/components/BrandMark";
import { useStoreBrand } from "@/src/lib/useStoreBrand";
import { useHydrated, useRedirectIfAuthed, FormError, AuthNoscript } from "@/src/lib/auth-ui";
import { VerifyEmailOtp } from "@/src/components/VerifyEmailOtp";


export function LoginPage() {
  const brand = useStoreBrand();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [rememberMe, setRememberMe] = useState(true);
  const [loading, setLoading] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [needsVerify, setNeedsVerify] = useState(false);
  const hydrated = useHydrated();
  const router = useRouter();
  // PA-2 / WS5-F7: already signed in → straight to the dashboard.
  useRedirectIfAuthed();

  // F-14: honour the ?next= target the visitor was sent here with
  // (e.g. /login?next=%2Fdashboard%3Ftab%3Dmessages from Contact Seller).
  // Only same-site absolute paths are accepted — never an external URL,
  // and never back to /login itself.
  const nextPath = () => {
    const n = new URLSearchParams(window.location.search).get("next");
    if (n && n.startsWith("/") && !n.startsWith("//") && !n.startsWith("/login")) return n;
    return null;
  };

  // Fix Round 7 (item 10): provider availability was verified against
  // the hosted Neon Auth project (2026-11-02): Google is ENABLED,
  // GitHub is NOT ("Provider is not supported or enabled"). Only
  // configured providers get a button — no dead buttons. Enabling
  // another provider is a Neon Auth console step; re-add its button
  // here once it is switched on there.
  const handleSocialLogin = async (provider: 'google') => {
    try {
      const { error } = await auth.signInWithOAuth({
        provider,
        options: {
          redirectTo: window.location.origin + (nextPath() || '/dashboard')
        }
      });
      if (error) throw error;
    } catch (err: any) {
      setFormError(err.message || "Social sign-in failed");
      toast.error("Social Authentication Error: " + err.message);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setLoading(true);
    setFormError(null);

    try {
        const { data: authData, error: authError } = await auth.signInWithPassword({
            email,
            password,
            rememberMe
        });

        if (authError) throw authError;

        // WS5-F6: a 200 with no user used to fall through silently and
        // leave the user sitting on the form. Every non-success path
        // now surfaces a visible error.
        if (!authData.user) {
            throw new Error("Sign-in did not complete — no session was created. Please try again.");
        }

        // Check role from profiles — BOUNDED (WS5-F6): this lookup used
        // to be awaited with no timeout after the session was already
        // created, so a slow data API stranded a signed-in user on the
        // login form for 15–30s+. After 8s we stop waiting and take the
        // normal buyer path; the role is re-read on the next page.
        const profileResult = await Promise.race([
            db
                .from('profiles')
                .select('role, username')
                .eq('id', authData.user.id)
                .single(),
            new Promise<null>((resolve) => setTimeout(() => resolve(null), 8000)),
        ]).catch(() => null);
        const profile = profileResult?.data ?? null;

        // F-14: the audit found a soft router.push after login could
        // leave the user sitting on the login form even though the
        // session was created. A hard navigation cannot stall that
        // way — the session cookie is already set at this point.
        if (profile) {
            lsSet("userRole", profile.role);
            lsSet("username", profile.username || "User");

            if (profile.role === 'admin' || profile.role === 'moderator') {
                // Staff land in the console; managers (moderator) are
                // redirected onward to the orders view inside it.
                window.location.assign("/admin");
            } else {
                window.location.assign(nextPath() || "/dashboard");
            }
        } else {
            // Fallback if profile trigger hasn't finished
            lsSet("userRole", "user");
            window.location.assign(nextPath() || "/dashboard");
        }
    } catch (err: any) {
        const message = err?.message || "Sign-in failed. Please try again.";
        setFormError(message);
        toast.error("Access Denied: " + message);
        setLoading(false);
        // WS5: the auth gate refused this sign-in because the address
        // is unverified — offer the code form right here instead of a
        // dead end.
        if (err?.code === "EMAIL_NOT_VERIFIED") setNeedsVerify(true);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col md:flex-row overflow-hidden font-sans text-slate-900">
      {/* Left Side: Illustration / Branding (Visible on Desktop) */}
      <div className="hidden md:flex md:w-1/2 bg-slate-50 relative p-16 flex-col justify-between overflow-hidden border-r border-slate-200">
        {/* Animated Background Elements */}
        <div className="absolute top-[-20%] left-[-10%] w-[80%] h-[80%] bg-[#1dbf73]/10 blur-[120px] rounded-full animate-float"></div>
        <div className="absolute bottom-[-10%] right-[-10%] w-[60%] h-[60%] bg-blue-500/10 blur-[100px] rounded-full animate-float" style={{ animationDelay: '2s' }}></div>
        
        <div className="relative z-10">
            <Link href="/" className="flex items-center gap-2 mb-12 group">
                {brand.logoUrl ? (
                    <img src={brand.logoUrl} alt={brand.name} className="w-10 h-10 rounded-xl object-cover border border-slate-200 shadow-sm group-hover:scale-110 transition-transform" />
                ) : (
                    <BrandTile size={40} />
                )}
                <span className="text-2xl font-display font-bold text-slate-900 tracking-tight"><BrandWordmark brand={brand} accentClassName="text-[#1dbf73]" builtin={<>Account<span className="text-[#1dbf73]">Store</span></>} /></span>
            </Link>

            <motion.div 
                initial={{ opacity: 0, x: -30 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ duration: 0.8, delay: 0.2 }}
                className="max-w-md"
            >
                <h1 className="text-5xl font-display font-bold text-slate-900 leading-tight mb-6">
                    Access the World's Most <span className="bg-gradient-to-r from-[#1dbf73] to-emerald-400 bg-clip-text text-transparent">Premium</span> Accounts.
                </h1>
                <p className="text-lg text-slate-500 font-medium leading-relaxed mb-10">
                    Premium accounts and subscriptions from a single verified seller — every order protected by escrow until you confirm delivery.
                </p>

                <div className="space-y-4">
                    {[
                        "Delivered by the store into your order vault",
                        "Support every day from your dashboard",
                        "Escrow buyer protection on every order"
                    ].map((text, i) => (
                        <div key={i} className="flex items-center gap-3 text-sm font-bold text-slate-700">
                            <CheckCircle2 className="w-5 h-5 text-[#1dbf73]" />
                            <span>{text}</span>
                        </div>
                    ))}
                </div>
            </motion.div>
        </div>

        <div className="relative z-10">
            {/* F-28: this card used to show a fabricated customer
                testimonial. It now states only what the store actually
                does — real buyer-protection facts, no invented people. */}
            <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xl shadow-slate-200/50">
                <div className="flex items-center gap-4 mb-4">
                    <div className="w-10 h-10 rounded-full bg-gradient-to-br from-[#1dbf73] to-emerald-500 flex items-center justify-center text-white font-bold shadow-lg shadow-emerald-500/30">
                        <ShieldCheck className="w-5 h-5" />
                    </div>
                    <div>
                        <div className="text-sm font-bold text-slate-900">Buyer Protection</div>
                        <div className="text-[10px] text-[#1dbf73] uppercase tracking-widest font-black">On Every Order</div>
                    </div>
                </div>
                <p className="text-xs text-slate-600 font-medium leading-relaxed">
                    Your payment is held in escrow until you confirm delivery. Credentials are delivered into the secure vault on your order page — and if they don't work, you can open a dispute for a replacement or a wallet refund.
                </p>
            </div>
        </div>
      </div>

      {/* Right Side: Login Form */}
      <div className="flex-1 flex flex-col justify-center items-center px-6 pb-6 pt-24 md:p-16 bg-white relative">
        {/* Mobile Header */}
        <div className="md:hidden absolute top-8 left-8">
            <Link href="/" className="flex items-center gap-2 py-2 -my-2">
                {brand.logoUrl ? (
                    <img src={brand.logoUrl} alt={brand.name} className="w-8 h-8 rounded-lg object-cover" />
                ) : (
                    <BrandTile size={32} />
                )}
                <span className="text-xl font-display font-bold text-slate-900"><BrandWordmark brand={brand} accentClassName="text-[#1dbf73]" builtin={<>Account<span className="text-[#1dbf73]">Store</span></>} /></span>
            </Link>
        </div>

        <motion.div 
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.5 }}
            className="w-full max-w-[440px]"
        >
            <div className="mb-10 text-center md:text-left">
                <h2 className="text-3xl font-display font-bold text-slate-900 mb-2">Welcome Back</h2>
                <p className="text-slate-500">Enter your credentials to access your account.</p>
            </div>

            <AuthNoscript />
            <form onSubmit={handleSubmit} className="space-y-6">
                <FormError message={formError} />
                {needsVerify ? (
                  <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-4">
                    <VerifyEmailOtp email={email} autoSend onVerified={() => setFormError("Email verified — sign in again to continue.")} />
                  </div>
                ) : null}
                <div className="space-y-4">
                    <div>
                        <label className="block text-xs font-bold text-slate-400 uppercase tracking-widest mb-2 ml-1">Email</label>
                        <div className="relative group">
                            <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none">
                                <User className="h-5 w-5 text-slate-300 group-focus-within:text-[#1dbf73] transition-colors" />
                            </div>
                            <input
                                type="email"
                                required
                                autoComplete="email"
                                inputMode="email"
                                className="w-full bg-slate-50 border border-slate-200 rounded-xl py-4 pl-12 pr-4 text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#1dbf73] focus:ring-4 focus:ring-[#1dbf73]/10 transition-all shadow-sm"
                                placeholder="name@domain.com"
                                value={email}
                                onChange={(e) => setEmail(e.target.value)}
                            />
                        </div>
                    </div>

                    <div>
                        <div className="flex justify-between items-center mb-2 ml-1">
                            <label className="block text-xs font-bold text-slate-400 uppercase tracking-widest">Password</label>
                            <a href="/forgot-password" className="inline-block px-1 py-2 -my-1 text-[10px] font-bold text-[#1dbf73] hover:text-[#19a463] transition-colors uppercase tracking-widest">Forgot?</a>
                        </div>
                        <div className="relative group">
                            <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none">
                                <Lock className="h-5 w-5 text-slate-300 group-focus-within:text-[#1dbf73] transition-colors" />
                            </div>
                            <input
                                type="password"
                                required
                                autoComplete="current-password"
                                className="w-full bg-slate-50 border border-slate-200 rounded-xl py-4 pl-12 pr-4 text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#1dbf73] focus:ring-4 focus:ring-[#1dbf73]/10 transition-all shadow-sm"
                                placeholder="••••••••"
                                value={password}
                                onChange={(e) => setPassword(e.target.value)}
                            />
                        </div>
                    </div>
                </div>

                <div className="flex items-center gap-3 ml-1 py-1">
                    <input type="checkbox" id="remember" checked={rememberMe} onChange={(e) => setRememberMe(e.target.checked)} className="w-5 h-5 rounded border-slate-200 bg-slate-50 text-[#1dbf73] focus:ring-[#1dbf73]/20" />
                    {/* WS5-F10: the checkbox is now actually sent to Neon
                        Auth as rememberMe. Platform limit: Neon caps the
                        session itself at ~7 days, so the honest promise
                        is "keep me signed in on this device" — unticking
                        makes the session end when the browser closes. */}
                    <label htmlFor="remember" className="text-xs text-slate-500 cursor-pointer select-none">Remember me on this device</label>
                </div>

                <button
                    type="submit"
                    disabled={!hydrated || loading}
                    className="w-full bg-gradient-to-r from-[#1dbf73] to-[#19a463] hover:from-[#19a463] hover:to-[#148852] text-white font-bold py-4 rounded-xl shadow-lg shadow-[#1dbf73]/20 transition-all duration-300 flex items-center justify-center gap-2 group transform hover:-translate-y-0.5 disabled:opacity-50 disabled:transform-none"
                >
                    {loading ? (
                        <>
                            <Loader2 className="w-5 h-5 animate-spin" />
                            Signing in…
                        </>
                    ) : !hydrated ? (
                        "Loading…"
                    ) : (
                        <>
                            Sign In
                            <ArrowRight className="w-5 h-5 group-hover:translate-x-1 transition-transform" />
                        </>
                    )}
                </button>

                <div className="relative py-4">
                    <div className="absolute inset-0 flex items-center">
                        <div className="w-full border-t border-slate-100"></div>
                    </div>
                    <div className="relative flex justify-center text-[10px] font-bold uppercase tracking-[0.3em]">
                        <span className="px-4 bg-white text-slate-400">Or continue with</span>
                    </div>
                </div>

                <div>
                    <button
                        type="button"
                        disabled={!hydrated}
                        onClick={() => handleSocialLogin('google')}
                        className="w-full flex items-center justify-center gap-2 py-3.5 min-h-[44px] rounded-xl border border-slate-100 bg-white shadow-sm transition-all duration-300 hover:bg-red-50 hover:text-red-600"
                    >
                        <Globe className="w-5 h-5" />
                        <span className="text-[10px] font-bold uppercase tracking-widest">Continue with Google</span>
                    </button>
                </div>
            </form>

            <div className="mt-12 text-center text-sm">
                <span className="text-slate-500">Don't have an account? </span>
                <Link href="/signup" className="inline-block py-2 text-[#1dbf73] font-bold hover:text-[#19a463] transition-colors underline underline-offset-4">Join now</Link>
            </div>
        </motion.div>
        
        {/* Floating Background Glow */}
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[120%] h-[120%] bg-[#1dbf73]/5 blur-[150px] rounded-full pointer-events-none"></div>
      </div>
    </div>
  );
}

