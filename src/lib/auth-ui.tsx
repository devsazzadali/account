"use client";

// AccountStoreOne — shared building blocks for the auth screens
// (login / signup / forgot-password / reset-password), FIX-4.
//
// Why these exist (WS5-F2/F3/F6, WS6-F1, PA-2): the auth forms were
// plain React onSubmit handlers. When page JS failed to load/hydrate,
// the form fell back to a native GET submit — a silent reload that
// created nothing and said nothing. The class fix:
//  • submit buttons render DISABLED in the server HTML and only enable
//    once the component has mounted (useHydrated) — a dead page can no
//    longer pretend to accept a submit;
//  • a <noscript> notice explains the situation when JS is off;
//  • every failure path renders a visible inline error (FormError),
//    in addition to any toast;
//  • signed-in visitors are bounced to /dashboard by a REAL session
//    check (useRedirectIfAuthed) — not by cookie presence, which
//    would loop on stale cookies.

import React, { useEffect, useState } from "react";
import { AlertCircle } from "lucide-react";
import { auth } from "./auth-client";

/** False during SSR / before mount, true once hydrated. */
export function useHydrated(): boolean {
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => setHydrated(true), []);
  return hydrated;
}

/**
 * PA-2 / WS5-F7: an authenticated user visiting /login, /signup or
 * /forgot-password is redirected to /dashboard. The session is
 * verified against Neon Auth (via the /api/auth proxy) before
 * redirecting, so an expired/stale cookie never causes a
 * dashboard↔login redirect loop.
 */
export function useRedirectIfAuthed() {
  useEffect(() => {
    let cancelled = false;
    auth
      .getSession()
      .then(({ data: { session } }) => {
        if (!cancelled && session?.user) {
          window.location.replace("/dashboard");
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);
}

/** Visible inline form error — auth failures must never be toast-only
 *  or silent (toasts are easy to miss and vanish). */
export function FormError({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <div
      role="alert"
      className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700"
    >
      <AlertCircle className="w-4.5 h-4.5 mt-0.5 shrink-0" size={18} />
      <span>{message}</span>
    </div>
  );
}

/** Password rules shown BEFORE the user can fail them (WS5-F9,
 *  WS16-F6). Neon Auth (Better Auth) enforces a minimum length of 8. */
export function PasswordRules() {
  return (
    <p className="text-[11px] leading-relaxed text-slate-500 font-medium ml-1">
      Use at least 8 characters. A longer mix of letters, numbers and symbols is stronger.
    </p>
  );
}

/** Rendered when JavaScript is unavailable: the auth forms cannot
 *  work without it, and the user must be told instead of facing a
 *  form that silently does nothing (WS6-F1). */
export function AuthNoscript() {
  return (
    <noscript>
      <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-800 mb-4">
        JavaScript is required to sign in securely. Please enable JavaScript (or try a
        different browser) and reload this page.
      </div>
    </noscript>
  );
}
