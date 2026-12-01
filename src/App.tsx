import { lazy, Suspense, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Layers,
  Loader2,
  LogOut,
  Map as MapIcon,
  Menu,
  Radio,
  RefreshCw,
  Shield,
  ShieldCheck,
  UserCheck,
  X,
} from 'lucide-react';
import { AuthGate } from './components/AuthGate';
import { ErrorBoundary } from './components/ErrorBoundary';
import { useAuth } from './hooks/useAuth';
import { useDashboardData } from './hooks/useDashboardData';
import type { UserProfile, UserRole } from './types';

const OverviewTab = lazy(() => import('./components/OverviewTab'));
const WorkspaceTab = lazy(() => import('./components/WorkspaceTab'));
const IntakeSimulatorTab = lazy(() => import('./components/IntakeSimulatorTab'));
const PilotAuditTab = lazy(() => import('./components/PilotAuditTab'));

export type { UserRole };
export type TabId = 'overview' | 'workspace' | 'simulator' | 'metrics';

interface NavTabItem {
  id: TabId;
  label: string;
  icon: typeof MapIcon;
}

const NAV_TABS: NavTabItem[] = [
  {
    id: 'overview',
    label: 'Command Map & Overview',
    icon: MapIcon,
  },
  {
    id: 'workspace',
    label: 'Root-Cause Workspace',
    icon: Layers,
  },
  {
    id: 'simulator',
    label: 'Live Intake Simulator',
    icon: Radio,
  },
  {
    id: 'metrics',
    label: 'Pilot Metrics & Audit',
    icon: BarChart3,
  },
];

interface AuthenticatedDashboardProps {
  user: User;
  profile: UserProfile;
  onSignOut: () => Promise<void>;
}

function AuthenticatedDashboard({
  user,
  profile,
  onSignOut,
}: AuthenticatedDashboardProps) {
  const [activeTabId, setActiveTabId] = useState<TabId>('overview');
  const [selectedClusterId, setSelectedClusterId] = useState<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const {
    clusters,
    grievances,
    interventions,
    auditLogs,
    loading,
    refreshing,
    error,
    lastSyncedAt,
    refreshData,
  } = useDashboardData(true);

  const activeTab =
    NAV_TABS.find((tab) => tab.id === activeTabId) ?? NAV_TABS[0];

  const handleSelectTab = (tabId: TabId) => {
    setActiveTabId(tabId);
    setMobileMenuOpen(false);
  };

  const handleSelectCluster = (clusterId: string) => {
    setSelectedClusterId(clusterId);
    setActiveTabId('workspace');
    setMobileMenuOpen(false);
  };

  const displayEmail = user.email ?? profile.email ?? 'Verified Account';

  return (
    <div className="flex min-h-screen bg-slate-100 text-slate-900">
      <a
        href="#main-content"
        className="sr-only z-50 rounded-lg bg-indigo-700 px-4 py-2 text-xs font-semibold text-white shadow-lg focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
      >
        Skip to main content
      </a>

      {/* Mobile Sidebar Backdrop */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-30 bg-slate-950/60 lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Left Deep Slate/Navy Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-72 flex-col border-r border-slate-800 bg-slate-950 text-slate-100 transition-transform duration-200 lg:static lg:translate-x-0 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex items-start justify-between border-b border-slate-800/90 px-5 py-5">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-indigo-500/20 text-indigo-300 ring-1 ring-indigo-400/30">
              <Shield className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-sm font-semibold leading-snug text-white">
                MP CM Helpline 181 — Root-Cause Intelligence
              </h1>
              <p className="mt-1 text-[11px] font-medium tracking-wide text-slate-400 uppercase">
                State Decision Support
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="rounded-md p-1 text-slate-400 hover:bg-slate-800 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 lg:hidden"
            aria-label="Close navigation"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <nav className="flex-1 space-y-1.5 px-3 py-4" aria-label="Primary">
          {NAV_TABS.map((tab) => {
            const Icon = tab.icon;
            const isActive = tab.id === activeTabId;
            return (
              <button
                key={tab.id}
                type="button"
                aria-current={isActive ? 'page' : undefined}
                onClick={() => handleSelectTab(tab.id)}
                className={`flex w-full items-center gap-3 rounded-lg px-3.5 py-2.5 text-left text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
                  isActive
                    ? 'bg-indigo-600/20 text-white ring-1 ring-indigo-400/40'
                    : 'text-slate-300 hover:bg-slate-900 hover:text-white'
                }`}
              >
                <Icon
                  className={`h-4 w-4 shrink-0 ${
                    isActive ? 'text-indigo-300' : 'text-slate-400'
                  }`}
                  aria-hidden="true"
                />
                <span className="truncate">{tab.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="border-t border-slate-800/90 px-4 py-4">
          <div className="rounded-lg bg-slate-900/90 p-3 text-xs text-slate-300 ring-1 ring-slate-800">
            <div className="flex items-center justify-between">
              <span className="font-medium text-slate-200">Data Store</span>
              <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-300">
                <span
                  className={`h-2 w-2 rounded-full ${
                    error
                      ? 'bg-rose-400'
                      : loading
                        ? 'animate-pulse bg-amber-400'
                        : 'bg-emerald-400'
                  }`}
                />
                {error ? 'Error' : loading ? 'Loading' : 'Live'}
              </span>
            </div>
            <div className="mt-2 grid grid-cols-2 gap-2 text-[11px] text-slate-400">
              <div>Clusters: {loading ? '—' : clusters.length}</div>
              <div>Tickets: {loading ? '—' : grievances.length}</div>
              <div>Actions: {loading ? '—' : interventions.length}</div>
              <div>Logs: {loading ? '—' : auditLogs.length}</div>
            </div>
          </div>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Header Bar */}
        <header className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 lg:hidden"
              aria-label="Open navigation"
            >
              <Menu className="h-4 w-4" aria-hidden="true" />
            </button>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-semibold text-slate-900 sm:text-lg">
                  {activeTab.label}
                </h2>
                {!error && !loading && (
                  <span className="hidden items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 ring-1 ring-emerald-200 sm:inline-flex">
                    <CheckCircle2 className="h-3 w-3" />
                    Connected
                  </span>
                )}
                {loading && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-700 ring-1 ring-amber-200">
                    <Activity className="h-3 w-3 animate-pulse" />
                    Syncing
                  </span>
                )}
              </div>
              {lastSyncedAt && (
                <p className="text-[11px] text-slate-500">
                  Last synced: {new Date(lastSyncedAt).toLocaleTimeString()}
                </p>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => void refreshData()}
              disabled={refreshing}
              aria-label="Refresh dashboard data"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 shadow-2xs transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>{refreshing ? 'Refreshing' : 'Refresh'}</span>
            </button>

            <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs">
              <span className="hidden font-medium text-slate-600 md:inline">
                {displayEmail}
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-indigo-100 px-2 py-0.5 text-[11px] font-semibold text-indigo-800 ring-1 ring-indigo-200">
                <UserCheck className="h-3 w-3" aria-hidden="true" />
                {profile.role}
              </span>
            </div>

            <button
              type="button"
              onClick={() => void onSignOut()}
              aria-label="Sign out of portal"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 shadow-2xs transition-colors hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Sign Out</span>
            </button>
          </div>
        </header>

        {/* Main Content Canvas */}
        <main id="main-content" tabIndex={-1} className="flex-1 p-4 focus:outline-none sm:p-6">
          {error && (
            <div
              role="alert"
              className="mb-6 flex flex-col gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" aria-hidden="true" />
                <div>
                  <p className="font-semibold">Supabase Query Error</p>
                  <p className="mt-0.5 font-mono text-xs text-rose-800">{error}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void refreshData()}
                className="self-start rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-rose-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 sm:self-center"
              >
                Retry
              </button>
            </div>
          )}

          <ErrorBoundary key={activeTabId}>
            <Suspense
              fallback={
                <div
                  role="status"
                  aria-live="polite"
                  className="flex min-h-[320px] items-center justify-center rounded-xl border border-slate-200 bg-white p-8 text-sm text-slate-600 shadow-xs"
                >
                  <Loader2 className="mr-2 h-4 w-4 animate-spin text-indigo-600" aria-hidden="true" />
                  <span>Loading module...</span>
                </div>
              }
            >
            {activeTabId === 'overview' && (
              <OverviewTab
                clusters={clusters}
                grievances={grievances}
                interventions={interventions}
                loading={loading}
                lastSyncedAt={lastSyncedAt}
                onSelectCluster={handleSelectCluster}
              />
            )}

            {activeTabId === 'workspace' && (
              <WorkspaceTab
                clusters={clusters}
                grievances={grievances}
                interventions={interventions}
                selectedClusterId={selectedClusterId}
                onSelectCluster={setSelectedClusterId}
                actorRole={profile.role}
                loading={loading}
                refreshData={refreshData}
              />
            )}

            {activeTabId === 'simulator' && (
              <IntakeSimulatorTab
                clusters={clusters}
                grievances={grievances}
                actorRole={profile.role}
                refreshData={refreshData}
                onOpenCluster={handleSelectCluster}
              />
            )}

            {activeTabId === 'metrics' && (
              <PilotAuditTab
                clusters={clusters}
                grievances={grievances}
                interventions={interventions}
                auditLogs={auditLogs}
                loading={loading}
              />
            )}
          </Suspense>
          </ErrorBoundary>
        </main>

        {/* Persistent Bottom Governance Footer Banner */}
        <footer className="sticky bottom-0 z-10 border-t border-slate-200 bg-slate-900 px-4 py-2.5 text-center text-xs text-slate-200 sm:px-6">
          <div className="mx-auto flex max-w-6xl items-center justify-center gap-2">
            <ShieldCheck className="h-4 w-4 shrink-0 text-amber-400" />
            <p className="italic">
              Advisory Analytics Only — No automated adverse action against
              complainants or officers. All interventions require departmental
              review.
            </p>
          </div>
        </footer>
      </div>
    </div>
  );
}

export function App() {
  const {
    session,
    user,
    profile,
    loading,
    authError,
    signIn,
    signOut,
    refreshProfile,
  } = useAuth();

  if (loading || !session || !user || !profile) {
    return (
      <AuthGate
        user={user}
        loading={loading}
        authError={authError}
        onSignIn={signIn}
        onSignOut={signOut}
        onRefreshProfile={refreshProfile}
      />
    );
  }

  return (
    <AuthenticatedDashboard
      key={user.id}
      user={user}
      profile={profile}
      onSignOut={signOut}
    />
  );
}

export default App;
