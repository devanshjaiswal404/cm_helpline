import { useState, type FormEvent } from 'react';
import type { User } from '@supabase/supabase-js';
import {
  AlertTriangle,
  Loader2,
  LogOut,
  RefreshCw,
  Shield,
  ShieldAlert,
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
    <div className="flex min-h-screen flex-col justify-between bg-[#F8FAFC] text-slate-900">
      <div className="flex flex-1 items-center justify-center px-4 py-12">
        <div className="w-full max-w-md space-y-6">
          {/* Minimal Wordmark Header */}
          <div className="text-center">
            <div className="inline-flex items-center gap-2 text-sm font-medium text-slate-600">
              <Shield className="h-4 w-4 text-slate-900" aria-hidden="true" />
              <span>MP CM Helpline 181</span>
            </div>
            <h1 className="mt-2 text-2xl font-semibold tracking-tight text-slate-900">
              Root-Cause Intelligence
            </h1>
            <p className="mt-1.5 text-sm text-slate-600">
              Verified access for Madhya Pradesh Department Officers &amp; PSMD Analysts.
            </p>
          </div>

          {loading ? (
            <div
              role="status"
              aria-live="polite"
              className="rounded-xl border border-slate-200 bg-white p-8 text-center"
            >
              <Loader2
                className="mx-auto h-5 w-5 animate-spin text-blue-600"
                aria-hidden="true"
              />
              <p className="mt-3 text-sm text-slate-600">
                Verifying session and role permissions...
              </p>
            </div>
          ) : user ? (
            /* Authenticated in Supabase Auth, but missing row in public.user_profiles */
            <div className="rounded-xl border border-slate-200 bg-white p-6">
              <div className="flex items-start gap-3">
                <ShieldAlert
                  className="mt-0.5 h-5 w-5 shrink-0 text-amber-600"
                  aria-hidden="true"
                />
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    Account pending role assignment in{' '}
                    <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs text-slate-800">
                      user_profiles
                    </code>
                  </h2>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                    Signed in as{' '}
                    <strong className="text-slate-900">
                      {user.email ?? user.id}
                    </strong>
                    , but no verified role (
                    <code className="text-slate-800">Department Officer</code> or{' '}
                    <code className="text-slate-800">PSMD Analyst</code>) is
                    assigned in{' '}
                    <code className="text-slate-800">public.user_profiles</code>.
                  </p>
                </div>
              </div>

              {authError && (
                <div
                  role="alert"
                  className="mt-4 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-900"
                >
                  <AlertTriangle
                    className="mt-0.5 h-4 w-4 shrink-0 text-red-600"
                    aria-hidden="true"
                  />
                  <span>{authError}</span>
                </div>
              )}

              <div className="mt-5 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => void onRefreshProfile()}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Recheck Role</span>
                </button>
                <button
                  type="button"
                  onClick={() => void onSignOut()}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-red-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-red-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                >
                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Sign Out</span>
                </button>
              </div>
            </div>
          ) : (
            /* Clean Flat Sign-In Card */
            <div className="rounded-xl border border-slate-200 bg-white p-6">
              {authError && (
                <div
                  role="alert"
                  className="mb-4 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-900"
                >
                  <AlertTriangle
                    className="mt-0.5 h-4 w-4 shrink-0 text-red-600"
                    aria-hidden="true"
                  />
                  <span>{authError}</span>
                </div>
              )}

              <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
                <div>
                  <label
                    htmlFor="auth-email"
                    className="block text-xs font-medium text-slate-700"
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
                    className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20 focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="auth-password"
                    className="block text-xs font-medium text-slate-700"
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
                    className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20 focus:outline-none"
                  />
                </div>

                <button
                  type="submit"
                  disabled={submitting || !email.trim() || !password}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      <span>Signing In...</span>
                    </>
                  ) : (
                    <span>Sign In</span>
                  )}
                </button>
              </form>

              <p className="mt-4 text-xs leading-relaxed text-slate-500">
                Roles are enforced server-side via PostgreSQL Row Level Security
                and <code className="text-slate-700">public.user_profiles</code>.
              </p>
            </div>
          )}
        </div>
      </div>

      <footer className="border-t border-slate-200 bg-white px-6 py-3 text-center text-xs text-slate-500">
        Advisory Analytics Only — No automated adverse action against complainants or officers. All interventions require departmental review.
      </footer>
    </div>
  );
}

export default AuthGate;
