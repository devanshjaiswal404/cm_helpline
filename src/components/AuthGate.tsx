import { useState, type FormEvent } from 'react';
import type { User } from '@supabase/supabase-js';
import {
  AlertTriangle,
  Loader2,
  Lock,
  LogOut,
  RefreshCw,
  Shield,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';

export interface AuthGateProps {
  user: User | null;
  loading: boolean;
  authError: string | null;
  onSignIn: (
    email: string,
    password: string
  ) => Promise<{ error: string | null }>;
  onSignOut: () => Promise<void>;
  onRefreshProfile: () => Promise<void>;
}

export function AuthGate({
  user,
  loading,
  authError,
  onSignIn,
  onSignOut,
  onRefreshProfile,
}: AuthGateProps) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password) return;
    setSubmitting(true);
    try {
      await onSignIn(email, password);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col justify-between bg-slate-950 text-slate-100">
      <div className="flex flex-1 items-center justify-center px-4 py-12">
        <div className="w-full max-w-md space-y-6">
          {/* Header Brand */}
          <div className="text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-indigo-500/20 text-indigo-300 ring-1 ring-indigo-400/30">
              <Shield className="h-6 w-6" />
            </div>
            <h1 className="mt-4 text-xl font-semibold tracking-tight text-white">
              MP CM Helpline 181 — Root-Cause Intelligence
            </h1>
            <p className="mt-1.5 text-xs text-slate-400">
              Restricted to verified Madhya Pradesh Department Officers & PSMD
              Analysts.
            </p>
          </div>

          {loading ? (
            <div
              role="status"
              aria-live="polite"
              className="rounded-2xl border border-slate-800 bg-slate-900/90 p-8 text-center shadow-xl"
            >
              <Loader2 className="mx-auto h-6 w-6 animate-spin text-indigo-400" aria-hidden="true" />
              <p className="mt-3 text-sm text-slate-300">
                Verifying session and role permissions...
              </p>
            </div>
          ) : user ? (
            /* Authenticated in Supabase Auth, but missing row in public.user_profiles */
            <div className="rounded-2xl border border-amber-500/30 bg-slate-900/95 p-6 shadow-xl">
              <div className="flex items-start gap-3">
                <div className="rounded-lg bg-amber-500/15 p-2 text-amber-300 ring-1 ring-amber-400/30">
                  <ShieldAlert className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-base font-semibold text-white">
                    Account pending role assignment in{' '}
                    <code className="rounded bg-slate-800 px-1.5 py-0.5 text-xs text-amber-200">
                      user_profiles
                    </code>
                  </h2>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-300">
                    Signed in as{' '}
                    <strong className="text-white">
                      {user.email ?? user.id}
                    </strong>
                    , but no verified role (<code className="text-slate-200">Department Officer</code> or{' '}
                    <code className="text-slate-200">PSMD Analyst</code>) is
                    assigned in <code className="text-slate-200">public.user_profiles</code>.
                  </p>
                </div>
              </div>

              {authError && (
                <div
                  role="alert"
                  className="mt-4 flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-950/60 p-3 text-xs text-rose-200"
                >
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" aria-hidden="true" />
                  <span>{authError}</span>
                </div>
              )}

              <div className="mt-5 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => void onRefreshProfile()}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-semibold text-slate-100 hover:bg-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Recheck Role</span>
                </button>
                <button
                  type="button"
                  onClick={() => void onSignOut()}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-rose-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-rose-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                >
                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Sign Out</span>
                </button>
              </div>
            </div>
          ) : (
            /* Sign-In Card */
            <div className="rounded-2xl border border-slate-800 bg-slate-900/95 p-6 shadow-xl">
              <div className="mb-5 flex items-center gap-2 border-b border-slate-800 pb-4">
                <Lock className="h-4 w-4 text-indigo-400" />
                <h2 className="text-sm font-semibold text-white">
                  Official Sign In
                </h2>
              </div>

              {authError && (
                <div
                  role="alert"
                  className="mb-4 flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-950/60 p-3 text-xs text-rose-200"
                >
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" aria-hidden="true" />
                  <span>{authError}</span>
                </div>
              )}

              <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
                <div>
                  <label
                    htmlFor="auth-email"
                    className="block text-xs font-medium text-slate-300"
                  >
                    Official Email
                  </label>
                  <input
                    id="auth-email"
                    type="email"
                    required
                    autoComplete="email"
                    disabled={submitting}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="officer@mp181.gov.in"
                    className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/30 focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="auth-password"
                    className="block text-xs font-medium text-slate-300"
                  >
                    Password
                  </label>
                  <input
                    id="auth-password"
                    type="password"
                    required
                    autoComplete="current-password"
                    disabled={submitting}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
                    className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/30 focus:outline-none"
                  />
                </div>

                <button
                  type="submit"
                  disabled={submitting || !email.trim() || !password}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-indigo-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>Signing In...</span>
                    </>
                  ) : (
                    <span>Sign In to Intelligence Portal</span>
                  )}
                </button>
              </form>

              <p className="mt-4 text-[11px] leading-relaxed text-slate-400">
                Roles are enforced server-side via PostgreSQL Row Level Security
                and <code className="text-slate-300">public.user_profiles</code>.
                Unauthenticated access to grievance data is disabled.
              </p>
            </div>
          )}
        </div>
      </div>

      <footer className="border-t border-slate-800/80 bg-slate-900/80 px-4 py-2.5 text-center text-xs text-slate-400">
        <div className="mx-auto flex max-w-5xl items-center justify-center gap-2">
          <ShieldCheck className="h-4 w-4 shrink-0 text-amber-400" />
          <p className="italic">
            Advisory Analytics Only — No automated adverse action against
            complainants or officers. All interventions require departmental
            review.
          </p>
        </div>
      </footer>
    </div>
  );
}

export default AuthGate;
