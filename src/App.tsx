import { lazy, Suspense, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import {
  AlertTriangle,
  BarChart3,
  Layers,
  Loader2,
  LogOut,
  Map as MapIcon,
  Menu,
  Radio,
  RefreshCw,
  Shield,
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
  title: string;
  icon: typeof MapIcon;
}

const NAV_TABS: NavTabItem[] = [
  {
    id: 'overview',
    label: 'Overview',
    title: 'Command Map & Overview',
    icon: MapIcon,
  },
  {
    id: 'workspace',
    label: 'Workspace',
    title: 'Root-Cause Workspace',
    icon: Layers,
  },
  {
    id: 'simulator',
    label: 'Intake',
    title: 'Live Intake Simulator',
    icon: Radio,
  },
  {
    id: 'metrics',
    label: 'Metrics & Audit',
    title: 'Pilot Metrics & Audit',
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
    <div className="flex min-h-screen flex-col bg-[#F8FAFC] text-slate-900">
      <a
        href="#main-content"
        className="sr-only z-50 rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
      >
        Skip to main content
      </a>

      {/* Clean Horizontal Top Navigation Bar */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
          {/* Left: Monochrome Wordmark */}
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              className="rounded-lg border border-slate-300 bg-white p-1.5 text-slate-700 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 md:hidden"
              aria-label={mobileMenuOpen ? 'Close navigation' : 'Open navigation'}
              aria-expanded={mobileMenuOpen}
            >
              {mobileMenuOpen ? (
                <X className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Menu className="h-4 w-4" aria-hidden="true" />
              )}
            </button>

            <div className="flex items-center gap-2">
              <Shield className="h-4 w-4 text-slate-900" aria-hidden="true" />
              <span className="text-sm font-semibold tracking-tight text-slate-900">
                MP 181
              </span>
              <span className="text-slate-300" aria-hidden="true">
                /
              </span>
              <span className="text-sm font-medium text-slate-500">
                Root-Cause
              </span>
            </div>
          </div>

          {/* Center: Single-Row Tab Links */}
          <nav
            className="hidden h-full items-center gap-6 md:flex"
            aria-label="Primary"
          >
            {NAV_TABS.map((tab) => {
              const Icon = tab.icon;
              const isActive = tab.id === activeTabId;
              return (
                <button
                  key={tab.id}
                  type="button"
                  aria-current={isActive ? 'page' : undefined}
                  onClick={() => handleSelectTab(tab.id)}
                  className={`inline-flex h-full items-center gap-1.5 border-b-2 px-1 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                    isActive
                      ? 'border-blue-600 text-blue-600'
                      : 'border-transparent text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </nav>

          {/* Right: Role Text, Refresh & Sign Out */}
          <div className="flex items-center gap-2.5">
            <div
              className="hidden items-center gap-2 text-xs text-slate-600 lg:flex"
              title={displayEmail}
            >
              <span className="font-medium text-slate-900">{profile.role}</span>
              <span className="text-slate-300" aria-hidden="true">
                •
              </span>
              <span className="max-w-[160px] truncate text-slate-500">
                {displayEmail}
              </span>
            </div>

            <span className="text-xs font-medium text-slate-700 lg:hidden">
              {profile.role}
            </span>

            <button
              type="button"
              onClick={() => void refreshData()}
              disabled={refreshing}
              aria-label="Refresh dashboard data"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span className="hidden sm:inline">
                {refreshing ? 'Refreshing' : 'Refresh'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => void onSignOut()}
              aria-label="Sign out of portal"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Sign Out</span>
            </button>
          </div>
        </div>

        {/* Mobile Navigation Menu */}
        {mobileMenuOpen && (
          <nav
            className="border-t border-slate-200 bg-white px-4 py-2 md:hidden"
            aria-label="Primary mobile"
          >
            <div className="flex flex-col gap-1">
              {NAV_TABS.map((tab) => {
                const Icon = tab.icon;
                const isActive = tab.id === activeTabId;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    aria-current={isActive ? 'page' : undefined}
                    onClick={() => handleSelectTab(tab.id)}
                    className={`flex items-center gap-2 rounded-lg px-3 py-2 text-left text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                      isActive
                        ? 'bg-blue-50 text-blue-600'
                        : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>
          </nav>
        )}
      </header>

      {/* Centered Breathing Content Container */}
      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 focus:outline-none sm:px-6"
      >
        <div className="mb-6 flex flex-wrap items-baseline justify-between gap-2">
          <h1 className="text-xl font-semibold tracking-tight text-slate-900">
            {activeTab.title}
          </h1>
          <div className="flex items-center gap-3 text-xs text-slate-500">
            <span>
              {loading
                ? 'Syncing...'
                : error
                  ? 'Connection error'
                  : `${clusters.length} clusters • ${grievances.length} tickets • ${interventions.length} actions • ${auditLogs.length} logs`}
            </span>
            {lastSyncedAt && (
              <span className="hidden sm:inline">
                • Synced {new Date(lastSyncedAt).toLocaleTimeString()}
              </span>
            )}
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="mb-6 flex flex-col gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="flex items-start gap-2.5">
              <AlertTriangle
                className="mt-0.5 h-4 w-4 shrink-0 text-red-600"
                aria-hidden="true"
              />
              <div>
                <p className="font-medium">Supabase Query Error</p>
                <p className="mt-0.5 font-mono text-xs text-red-800">{error}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void refreshData()}
              className="self-start rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 sm:self-center"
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
                className="flex min-h-[320px] items-center justify-center rounded-xl border border-slate-200 bg-white p-8 text-sm text-slate-600"
              >
                <Loader2
                  className="mr-2 h-4 w-4 animate-spin text-blue-600"
                  aria-hidden="true"
                />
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

      {/* Quiet Single-Line Advisory Footer */}
      <footer className="border-t border-slate-200 bg-white px-6 py-3 text-center text-xs text-slate-500">
        Advisory Analytics Only — No automated adverse action against complainants or officers. All interventions require departmental review.
      </footer>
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
