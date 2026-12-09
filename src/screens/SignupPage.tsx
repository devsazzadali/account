"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { User, Lock, Mail, Shield, ArrowRight, CheckCircle2, Globe, Loader2 } from "lucide-react";
import { motion } from "framer-motion";
import { db } from "../lib/dbclient";
import { auth } from "../lib/auth-client";
import { toast } from "react-hot-toast";
import { lsGet, lsSet } from "@/src/lib/storage";
import { BrandWordmark, BrandTile } from "@/src/components/BrandMark";
import { useStoreBrand } from "@/src/lib/useStoreBrand";
import { useHydrated, useRedirectIfAuthed, FormError, PasswordRules, AuthNoscript } from "@/src/lib/auth-ui";
import { VerifyEmailOtp } from "@/src/components/VerifyEmailOtp";


export function SignupPage() {
  const brand = useStoreBrand();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [verifyPending, setVerifyPending] = useState(false);
  const hydrated = useHydrated();
  const router = useRouter();
  // PA-2 / WS5-F7: already signed in → straight to the dashboard.
  useRedirectIfAuthed();

  // Fix Round 7 (item 10): only providers actually enabled on the
  // hosted Neon Auth project get a button — Google yes, GitHub no
  // (verified 2026-11-02; see LoginPage for the full note).
  const handleSocialLogin = async (provider: 'google') => {
    try {
      const { error } = await auth.signInWithOAuth({
        provider,
        options: {
          redirectTo: window.location.origin + '/dashboard'
        }
      });
      if (error) throw error;
    } catch (err: any) {
      setFormError(err.message || "Social sign-in failed");
      toast.error("Social Registration Error: " + err.message);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setFormError(null);
    // WS5-F9: the rules are printed under the field, and the failure is
    // shown inline BEFORE any network call — never a silent rejection.
    if (password.length < 8) {
        setFormError("Your password is too short — use at least 8 characters.");
        return;
    }
    if (password !== confirmPassword) {
        setFormError("Passwords do not match");
        toast.error("Passwords do not match");
        return;
    }

    setLoading(true);
    try {
        // F-15: the name typed here becomes the account's real display /
        // legal identity name (auth user name → profile full_name). The
        // username keeps its email-derived value — other systems key off
        // it — but nothing user-facing should present the email local
        // part as the person's name anymore.
        const displayName = name.trim();
        const { data, error, pendingVerification } = await auth.signUp({
            email,
            password,
            options: {
                data: {
                    user_name: email.split('@')[0],
                    full_name: displayName || email.split('@')[0],
                }
            }
        });

        if (error) throw error;

        // WS5-F2: auth.signUp now verifies against a real get-session
        // round-trip, so reaching here with a session means the account
        // AND the sign-in genuinely exist. A created-but-unverified
        // account gets its own honest state instead of a fake success.
        if (pendingVerification) {
            setVerifyPending(true);
            setLoading(false);
            return;
        }

        if (data.user && data.session) {
            toast.success("Account created! Please check your email for verification if required.");
            lsSet("userRole", "user");
            lsSet("username", email.split('@')[0]);
            // Hard navigation (same F-14 class as login): a soft
            // router.push could leave a registered user sitting on the
            // signup form.
            window.location.assign("/dashboard");
            return;
        }

        throw new Error("Registration did not complete — please try again.");
    } catch (err: any) {
        const message = err?.message || "Registration failed. Please try again.";
        setFormError(message);
        toast.error("Registration Error: " + message);
        setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col md:flex-row overflow-hidden font-sans text-slate-900">
      {/* Left Side: Branding / Features (Desktop) */}
      <div className="hidden md:flex md:w-1/2 bg-gradient-to-tr from-slate-900 via-slate-800 to-primary-950 relative p-16 flex-col justify-between overflow-hidden">
        {/* Animated Background Elements */}
        <div className="absolute top-[-10%] right-[-10%] w-[80%] h-[80%] bg-blue-500/10 blur-[120px] rounded-full animate-float"></div>
        <div className="absolute bottom-[-20%] left-[-10%] w-[70%] h-[70%] bg-primary-500/10 blur-[100px] rounded-full animate-float" style={{ animationDelay: '1.5s' }}></div>
        
        <div className="relative z-10">
            <Link href="/" className="flex items-center gap-2 mb-12 group">
                {brand.logoUrl ? (
                    <img src={brand.logoUrl} alt={brand.name} className="w-10 h-10 rounded-xl object-cover border border-white/20 group-hover:scale-110 transition-transform" />
                ) : (
                    <BrandTile size={40} />
                )}
                <span className="text-2xl font-display font-bold text-white tracking-tight"><BrandWordmark brand={brand} accentClassName="text-primary-400" builtin={<>Account<span className="text-primary-400">Store</span></>} /></span>
            </Link>

            <motion.div 
                initial={{ opacity: 0, x: -30 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ duration: 0.8, delay: 0.2 }}
                className="max-w-md"
            >
                <h1 className="text-5xl font-display font-bold text-white leading-tight mb-6">
                    Create Your <span className="bg-gradient-to-r from-primary-400 to-blue-400 bg-clip-text text-transparent">Account</span> — It Takes a Minute.
                </h1>
                <p className="text-lg text-slate-300 font-light leading-relaxed mb-10">
                    Create an account to buy from one verified seller — every order protected by escrow, with your credentials delivered to your order vault.
                </p>

                <div className="space-y-6">
                    {[
                        { title: "One Verified Seller", desc: "Every product is sold and delivered by Account Store One itself — no third-party sellers." },
                        { title: "Buyer Protection", desc: "Every payment is held in escrow until you confirm delivery." },
                        { title: "Delivered to Your Vault", desc: "Your credentials appear on your order page as soon as delivery is ready." }
                    ].map((item, i) => (
                        <div key={i} className="flex items-start gap-4">
                            <div className="mt-1 p-1 bg-primary-500/20 rounded-full border border-primary-500/30">
                                <CheckCircle2 className="w-4 h-4 text-primary-400" />
                            </div>
                            <div>
                                <div className="text-sm font-bold text-white mb-0.5">{item.title}</div>
                                <div className="text-xs text-slate-400">{item.desc}</div>
                            </div>
                        </div>
                    ))}
                </div>
            </motion.div>
        </div>

        <div className="relative z-10 flex items-center gap-4 text-slate-500 text-[10px] font-bold uppercase tracking-widest">
            <span>Verified Seller</span>
            <div className="w-1 h-1 bg-white/10 rounded-full"></div>
            <span>Escrow Protected</span>
            <div className="w-1 h-1 bg-white/10 rounded-full"></div>
            <span>Support Every Day</span>
        </div>
      </div>

      {/* Right Side: Signup Form */}
      <div className="flex-1 flex flex-col justify-center items-center px-6 pb-6 pt-24 md:p-16 bg-white relative">
        {/* Mobile Header */}
        <div className="md:hidden absolute top-8 left-8">
            <Link href="/" className="flex items-center gap-2">
                {brand.logoUrl ? (
                    <img src={brand.logoUrl} alt={brand.name} className="w-8 h-8 rounded-lg object-cover" />
                ) : (
                    <BrandTile size={32} />
                )}
                <span className="text-xl font-display font-bold text-slate-900"><BrandWordmark brand={brand} accentClassName="text-primary-600" builtin={<>Account<span className="text-primary-600">Store</span></>} /></span>
            </Link>
        </div>

        <motion.div 
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.5 }}
            className="w-full max-w-[460px]"
        >
            <div className="mb-10 text-center md:text-left">
                <h2 className="text-3xl font-display font-bold text-slate-900 mb-2">Create Account</h2>
                <p className="text-slate-500">Join the elite community of digital asset owners.</p>
            </div>

            <AuthNoscript />
            {verifyPending ? (
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-6 py-6 text-center">
                <CheckCircle2 className="w-10 h-10 text-emerald-600 mx-auto mb-3" />
                <h3 className="text-lg font-bold text-slate-900 mb-2">Account created</h3>
                <p className="text-sm text-slate-600 leading-relaxed mb-5">
                  We sent a 6-digit verification code to <span className="font-bold text-slate-900">{email}</span>.
                  Enter it below to verify your address — the code expires in 10 minutes.
                </p>
                <VerifyEmailOtp email={email} autoSend />
                <Link href="/login" className="inline-block mt-4 py-2 text-primary-600 font-bold hover:text-primary-500 transition-colors underline underline-offset-4">Go to sign in</Link>
              </div>
            ) : (
            <form onSubmit={handleSubmit} className="space-y-6">
                <FormError message={formError} />
                <div className="space-y-4">
                    <div className="grid grid-cols-1 gap-4">
                        <div>
                            <label className="block text-xs font-bold text-slate-400 uppercase tracking-widest mb-2 ml-1">Full Name</label>
                            <div className="relative group">
                                <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none">
                                    <User className="h-5 w-5 text-slate-300 group-focus-within:text-primary-600 transition-colors" />
                                </div>
                                <input
                                    type="text"
                                    required
                                    autoComplete="name"
                                    className="w-full bg-slate-50 border border-slate-200 rounded-xl py-4 pl-12 pr-4 text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-primary-500 focus:ring-4 focus:ring-primary-500/5 transition-all shadow-sm"
                                    placeholder="Your full name"
                                    value={name}
                                    onChange={(e) => setName(e.target.value)}
                                />
                            </div>
                        </div>
                        <div>
                            <label className="block text-xs font-bold text-slate-400 uppercase tracking-widest mb-2 ml-1">Email Address</label>
                            <div className="relative group">
                                <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none">
                                    <Mail className="h-5 w-5 text-slate-300 group-focus-within:text-primary-600 transition-colors" />
                                </div>
                                <input
                                    type="email" autoComplete="email"
                                    required
                                    className="w-full bg-slate-50 border border-slate-200 rounded-xl py-4 pl-12 pr-4 text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-primary-500 focus:ring-4 focus:ring-primary-500/5 transition-all shadow-sm"
                                    placeholder="Your email address"
                                    value={email}
                                    onChange={(e) => setEmail(e.target.value)}
                                />
                            </div>
                        </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div>
                            <label className="block text-xs font-bold text-slate-400 uppercase tracking-widest mb-2 ml-1">Password</label>
                            <div className="relative group">
                                <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none">
                                    <Lock className="h-5 w-5 text-slate-300 group-focus-within:text-primary-600 transition-colors" />
                                </div>
                                <input
                                    type="password" autoComplete="new-password"
                                    required
                                    minLength={8}
                                    className="w-full bg-slate-50 border border-slate-200 rounded-xl py-4 pl-12 pr-4 text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-primary-500 focus:ring-4 focus:ring-primary-500/5 transition-all shadow-sm"
                                    placeholder="••••••••"
                                    value={password}
                                    onChange={(e) => setPassword(e.target.value)}
                                />
                            </div>
                            <div className="mt-2"><PasswordRules /></div>
                        </div>
                        <div>
                            <label className="block text-xs font-bold text-slate-400 uppercase tracking-widest mb-2 ml-1">Confirm</label>
                            <div className="relative group">
                                <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none">
                                    <Shield className="h-5 w-5 text-slate-300 group-focus-within:text-primary-600 transition-colors" />
                                </div>
                                <input
                                    type="password" autoComplete="new-password"
                                    required
                                    className="w-full bg-slate-50 border border-slate-200 rounded-xl py-4 pl-12 pr-4 text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-primary-500 focus:ring-4 focus:ring-primary-500/5 transition-all shadow-sm"
                                    placeholder="••••••••"
                                    value={confirmPassword}
                                    onChange={(e) => setConfirmPassword(e.target.value)}
                                />
                            </div>
                        </div>
                    </div>
                </div>

                <div className="flex items-start gap-3 ml-1">
                    <input type="checkbox" id="terms" required className="w-5 h-5 mt-0.5 rounded border-slate-200 bg-slate-50 text-primary-600 focus:ring-primary-500/20" />
                    <label htmlFor="terms" className="text-xs text-slate-500 cursor-pointer select-none leading-relaxed">
                        I agree to the <a href="/terms" className="text-primary-600 hover:text-primary-500 transition-colors underline">Terms of Service</a> and <a href="/privacy" className="text-primary-600 hover:text-primary-500 transition-colors underline">Privacy Policy</a>.
                    </label>
                </div>

                <button
                    type="submit"
                    disabled={!hydrated || loading}
                    className="w-full bg-gradient-to-r from-primary-600 to-primary-500 hover:from-primary-500 hover:to-primary-400 text-white font-bold py-4 rounded-xl shadow-lg shadow-primary-500/20 transition-all duration-300 flex items-center justify-center gap-2 group transform hover:-translate-y-0.5 disabled:opacity-50 disabled:transform-none"
                >
                    {loading ? (
                        <>
                            <Loader2 className="w-5 h-5 animate-spin" />
                            Creating account…
                        </>
                    ) : !hydrated ? (
                        "Loading…"
                    ) : (
                        <>
                            Create Account
                            <ArrowRight className="w-5 h-5 group-hover:translate-x-1 transition-transform" />
                        </>
                    )}
                </button>

                <div className="relative py-4">
                    <div className="absolute inset-0 flex items-center">
                        <div className="w-full border-t border-slate-100"></div>
                    </div>
                    <div className="relative flex justify-center text-[10px] font-bold uppercase tracking-[0.3em]">
                        <span className="px-4 bg-white text-slate-400">Or register with</span>
                    </div>
                </div>

                <div>
                    <button
                        type="button"
                        disabled={!hydrated}
                        onClick={() => handleSocialLogin('google')}
                        className="w-full flex items-center justify-center gap-2 py-3.5 min-h-[44px] rounded-xl border border-slate-100 bg-white shadow-sm transition-all duration-300 hover:bg-red-50 hover:text-red-600"
                    >
                        <Globe className="w-4 h-4" />
                        <span className="text-[10px] font-bold uppercase tracking-widest">Continue with Google</span>
                    </button>
                </div>
            </form>
            )}

            <div className="mt-12 text-center text-sm">
                <span className="text-slate-500">Already have an account? </span>
                <Link href="/login" className="inline-block py-2 text-primary-600 font-bold hover:text-primary-500 transition-colors underline underline-offset-4">Sign in</Link>
            </div>
        </motion.div>
        
        {/* Floating Background Glow */}
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[120%] h-[120%] bg-blue-500/5 blur-[150px] rounded-full pointer-events-none"></div>
      </div>
    </div>
  );
}

