// AccountStoreOne — browser auth client (Neon Auth / Managed Better Auth).
//
// Replaces the old hosted-auth calls with same-origin requests to the
// /api/auth/* proxy (which forwards to Neon Auth). Return shapes mirror
// what the screens were written against ({ data: { user, session }, error }).
// After sign-up/sign-in the app profile row is materialized by calling
// GET /api/me (the server creates it on first sight of the auth user).

export interface AuthUserShape {
  id: string;
  email: string;
  email_confirmed_at: string | null;
  user_metadata: { user_name?: string; full_name?: string; avatar_url?: string };
}

export interface AuthSessionShape {
  user: AuthUserShape;
  access_token: string;
}

type AuthResult = {
  data: { user: AuthUserShape | null; session: AuthSessionShape | null };
  error: { message: string; code?: string } | null;
  /** Sign-up created the account but Neon Auth requires email
   *  verification before it issues a session — the caller must show
   *  "check your email, then sign in", NOT a signed-in success. */
  pendingVerification?: boolean;
};

/** Fired on window after any auth action that changes session state
 *  (sign-in / sign-up / sign-out) so long-lived chrome like the Header
 *  can refetch the session immediately instead of waiting for its next
 *  poll (WS5-F5: header lagged behind reality until navigation). */
export const AUTH_CHANGED_EVENT = "aso:auth-changed";

function notifyAuthChanged() {
  try {
    window.dispatchEvent(new Event(AUTH_CHANGED_EVENT));
  } catch {
    // non-browser context — nothing to notify
  }
}

function toUserShape(u: any): AuthUserShape | null {
  if (!u) return null;
  return {
    id: u.id,
    email: u.email,
    email_confirmed_at: u.emailVerified ? new Date().toISOString() : null,
    user_metadata: { user_name: u.name || undefined, full_name: u.name || undefined, avatar_url: u.image || undefined },
  };
}

let cachedSession: AuthSessionShape | null = null;
let cacheAt = 0;
let sessionInFlight: Promise<AuthSessionShape | null> | null = null;

async function fetchSession(force = false): Promise<AuthSessionShape | null> {
  if (!force && cachedSession && Date.now() - cacheAt < 10_000) return cachedSession;
  // Concurrent consumers (shell + page + widgets mounting together) share
  // one in-flight get-session instead of each issuing its own request.
  if (!force && sessionInFlight) return sessionInFlight;
  const p = fetchSessionUncached();
  if (!force) {
    sessionInFlight = p;
    p.finally(() => { if (sessionInFlight === p) sessionInFlight = null; });
  }
  return p;
}

async function fetchSessionUncached(): Promise<AuthSessionShape | null> {
  try {
    // Bounded wait: this fetch backs EVERY getSession() consumer through
    // one shared in-flight promise, so a connection that stalls without
    // answering would otherwise wedge sign-in state, checkout and the
    // admin shell behind it forever. 12s then treat as "no session"
    // (the caller's normal signed-out path) instead of hanging.
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 12_000);
    let res: Response;
    try {
      res = await fetch("/api/auth/get-session", { credentials: "same-origin", signal: ctl.signal });
    } finally {
      clearTimeout(timer);
    }
    if (!res.ok) {
      cachedSession = null;
      return null;
    }
    const json = await res.json();
    const user = toUserShape(json?.user);
    cachedSession = user ? { user, access_token: json?.session?.token || "" } : null;
    cacheAt = Date.now();
    return cachedSession;
  } catch {
    return null;
  }
}

async function ensureProfile() {
  try {
    await fetch("/api/me", { credentials: "same-origin" });
  } catch {
    // profile creation is retried on the next /api/me or data call
  }
}

// Bounded + never-throwing (WS5-F6 / WS6-F1): sign-in used to strand
// users 15–30s+ with no feedback because this fetch had NO timeout and
// a stalled connection hung the submit handler forever. Every auth POST
// now aborts at 20s, and transport failures come back as a non-OK
// result carrying a human message — so EVERY caller's existing
// `if (!res.ok) → surface error` path fires instead of an exception
// escaping (or a spinner spinning) silently.
const POST_TIMEOUT_MS = 20_000;

async function post(path: string, body: Record<string, unknown>): Promise<{ json: any; res: Response }> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), POST_TIMEOUT_MS);
  try {
    const res = await fetch(`/api/auth/${path}`, {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: ctl.signal,
    });
    const json = await res.json().catch(() => ({}));
    return { json, res };
  } catch {
    const timedOut = ctl.signal.aborted;
    return {
      json: {
        message: timedOut
          ? "The sign-in service took too long to respond. Check your connection and try again."
          : "Could not reach the sign-in service. Check your connection and try again.",
      },
      res: { ok: false, status: 0 } as Response,
    };
  } finally {
    clearTimeout(timer);
  }
}

function errMessage(json: any, fallback: string): string {
  return json?.message || json?.error?.message || json?.error || fallback;
}

export const auth = {
  async getSession(): Promise<{ data: { session: AuthSessionShape | null } }> {
    const session = await fetchSession();
    return { data: { session } };
  },

  /** Force a fresh get-session round-trip (header refetch on focus /
   *  route change / auth actions — WS5-F5). */
  async refreshSession(): Promise<AuthSessionShape | null> {
    return fetchSession(true);
  },

  async signInWithPassword(input: { email: string; password: string; rememberMe?: boolean }): Promise<AuthResult> {
    // WS5-F10: the "Remember me" checkbox was never wired — the flag
    // simply wasn't sent, so Neon Auth always applied its default.
    // Better Auth semantics: rememberMe=true → persistent session
    // cookie (Neon caps the session itself at ~7 days server-side);
    // rememberMe=false → browser-session cookie, gone when the
    // browser closes. Default stays true to preserve prior behaviour
    // for callers that don't pass it.
    const { json, res } = await post("sign-in/email", {
      email: input.email,
      password: input.password,
      rememberMe: input.rememberMe ?? true,
    });
    if (!res.ok) return { data: { user: null, session: null }, error: { message: errMessage(json, "Invalid email or password"), code: typeof json?.code === "string" ? json.code : undefined } };
    cacheAt = 0;
    const user = toUserShape(json.user);
    cachedSession = user ? { user, access_token: json.token || "" } : null;
    cacheAt = Date.now();
    if (user) {
      await ensureProfile();
      notifyAuthChanged();
    }
    return { data: { user, session: cachedSession }, error: null };
  },

  async signUp(input: {
    email: string;
    password: string;
    options?: { data?: { user_name?: string; full_name?: string } };
  }): Promise<AuthResult> {
    const name = input.options?.data?.full_name || input.options?.data?.user_name || input.email.split("@")[0];
    const { json, res } = await post("sign-up/email", { email: input.email, password: input.password, name });
    if (!res.ok) return { data: { user: null, session: null }, error: { message: errMessage(json, "Registration failed") } };
    // WS5-F2: NEVER trust the sign-up response body alone. The old code
    // cached a "session" built from the response even when Neon Auth
    // had not actually issued one (e.g. email verification pending),
    // and callers that saw no user showed nothing at all — on mobile
    // the form just cleared and no account/session existed. Verify
    // against a real get-session round-trip:
    //  • session present → genuinely signed in;
    //  • user in response but NO session → account created, sign-in
    //    still gated (verification) → pendingVerification;
    //  • neither → the registration did not take: report an error
    //    instead of silently succeeding/failing.
    const user = toUserShape(json.user);
    const session = await fetchSession(true);
    if (session?.user) {
      await ensureProfile();
      notifyAuthChanged();
      return { data: { user: session.user, session }, error: null };
    }
    if (user) {
      return { data: { user, session: null }, error: null, pendingVerification: true };
    }
    return {
      data: { user: null, session: null },
      error: { message: "Registration did not complete — no account was created. Please try again." },
    };
  },

  async signInWithOAuth(input: { provider: string; options?: { redirectTo?: string } }): Promise<{ error: { message: string } | null }> {
    const callbackURL = input.options?.redirectTo || `${window.location.origin}/dashboard`;
    try {
      const { json, res } = await post("sign-in/social", { provider: input.provider, callbackURL });
      if (!res.ok) return { error: { message: errMessage(json, "Social sign-in failed") } };
      if (json?.url) {
        window.location.href = json.url;
        return { error: null };
      }
      return { error: { message: "Social sign-in is not available for this provider" } };
    } catch (err) {
      return { error: { message: err instanceof Error ? err.message : "Social sign-in failed" } };
    }
  },

  async signOut(): Promise<{ error: null }> {
    try {
      await post("sign-out", {});
    } catch {
      // session cookie may already be gone; treat as signed out
    }
    cachedSession = null;
    cacheAt = 0;
    notifyAuthChanged();
    return { error: null };
  },

  /** Change password (requires the current password — Better Auth rule). */
  async updateUser(input: { password?: string; currentPassword?: string; data?: Record<string, unknown> }): Promise<{ data: { user: AuthUserShape | null }; error: { message: string } | null }> {
    if (input.password) {
      const { json, res } = await post("change-password", {
        newPassword: input.password,
        currentPassword: input.currentPassword || "",
        // WS5-F11 / WS16-F5: changing the password signs out every
        // other device/session — a password change after a suspected
        // compromise must not leave the old sessions alive.
        revokeOtherSessions: true,
      });
      if (!res.ok) return { data: { user: null }, error: { message: errMessage(json, "Password change failed") } };
      return { data: { user: toUserShape(json.user) }, error: null };
    }
    if (input.data) {
      const { json, res } = await post("update-user", input.data);
      if (!res.ok) return { data: { user: null }, error: { message: errMessage(json, "Update failed") } };
      return { data: { user: toUserShape(json) }, error: null };
    }
    return { data: { user: null }, error: null };
  },

  /** Ask Neon Auth (Better Auth) to re-send the verification email for
   *  this address. The endpoint only mails accounts that exist and are
   *  still unverified; the caller surfaces the server's real answer —
   *  success must never be faked when delivery is not configured. */
  async sendVerificationEmail(email: string): Promise<{ error: { message: string } | null }> {
    const callbackURL = `${window.location.origin}/dashboard`;
    const { json, res } = await post("send-verification-email", { email, callbackURL });
    if (!res.ok) return { error: { message: errMessage(json, "Could not send the verification email") } };
    return { error: null };
  },

  /** Verify an email address with the 6-digit code Neon Auth emailed
   *  (WS5, 2026-12-05). The project's verification flow is code-based —
   *  the email carries a code, not a link — and this endpoint is how
   *  the code is redeemed: POST /email-otp/verify-email. A wrong code
   *  comes back as a real server error (INVALID_OTP) and is surfaced
   *  verbatim; nothing is faked client-side. */
  async verifyEmailOtp(email: string, otp: string): Promise<{ error: { message: string } | null }> {
    const { json, res } = await post("email-otp/verify-email", { email, otp });
    if (!res.ok) return { error: { message: errMessage(json, "That code did not work — check it and try again") } };
    return { error: null };
  },

  async resetPasswordForEmail(email: string, opts?: { redirectTo?: string }): Promise<{ error: { message: string } | null }> {
    const redirectTo = opts?.redirectTo || `${window.location.origin}/reset-password`;
    // Neon Auth (Managed Better Auth) retired the "forget-password"
    // endpoint name — it now answers 404; the live endpoint is
    // "request-password-reset" (verified 2026-12-02: forget-password →
    // 404, request-password-reset → 200 + reset token issued).
    const { json, res } = await post("request-password-reset", { email, redirectTo });
    if (!res.ok) return { error: { message: errMessage(json, "Could not send reset email") } };
    return { error: null };
  },

  async resetPassword(input: { newPassword: string; token: string }): Promise<{ error: { message: string } | null }> {
    const { json, res } = await post("reset-password", { newPassword: input.newPassword, token: input.token });
    if (!res.ok) return { error: { message: errMessage(json, "Password reset failed — the link may have expired") } };
    return { error: null };
  },

  onAuthStateChange(callback: (event: string, session: AuthSessionShape | null) => void) {
    let lastUserId: string | null | undefined = undefined;
    let stopped = false;
    const check = async (initial = false) => {
      const session = await fetchSession(true);
      const uid = session?.user?.id ?? null;
      if (!stopped && (initial || uid !== lastUserId)) {
        callback(initial ? "INITIAL_SESSION" : uid ? "SIGNED_IN" : "SIGNED_OUT", session);
      }
      lastUserId = uid;
    };
    check(true);
    const timer = setInterval(() => check(false), 20_000);
    return {
      data: {
        subscription: {
          unsubscribe() {
            stopped = true;
            clearInterval(timer);
          },
        },
      },
    };
  },
};
