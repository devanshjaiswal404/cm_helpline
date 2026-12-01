import { useCallback, useMemo, useState, type FormEvent } from 'react';
import {
  AlertOctagon,
  ArrowRight,
  Calendar,
  Check,
  CheckCircle2,
  ClipboardList,
  Edit3,
  FileText,
  Info,
  Languages,
  Layers,
  Minus,
  Plus,
  Quote,
  ShieldAlert,
  Sparkles,
  TrendingDown,
  TrendingUp,
  XCircle,
} from 'lucide-react';
import type { UserRole } from '../App';
import { computeInterventionImpact } from '../lib/interventionImpact';
import {
  reviewClusterWithAudit,
  saveInterventionWithAudit,
} from '../services/grievanceService';
import type { Cluster, Grievance, Intervention } from '../types';
import { UnassignedDiscoveryPanel } from './UnassignedDiscoveryPanel';

export interface WorkspaceTabProps {
  clusters: Cluster[];
  grievances: Grievance[];
  interventions: Intervention[];
  selectedClusterId: string | null;
  onSelectCluster: (clusterId: string) => void;
  actorRole: UserRole;
  loading: boolean;
  refreshData: () => Promise<void>;
}

type BilingualMode = 'en' | 'hi';
type InterventionStatus = 'PLANNED' | 'IN_PROGRESS' | 'COMPLETED';

function formatStatusLabel(status: string): string {
  return status
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function getReviewStatusBadgeClass(status: string): string {
  const normalized = status.toLowerCase();
  if (normalized === 'accepted' || normalized === 'approved') {
    return 'bg-emerald-50 text-emerald-700 ring-emerald-200';
  }
  if (normalized === 'modified' || normalized === 'in_review') {
    return 'bg-amber-50 text-amber-700 ring-amber-200';
  }
  if (normalized === 'rejected') {
    return 'bg-rose-50 text-rose-700 ring-rose-200';
  }
  return 'bg-slate-100 text-slate-700 ring-slate-200';
}

function normalizeInterventionStatus(status: string): InterventionStatus {
  const upper = status.trim().toUpperCase();
  if (upper === 'IN_PROGRESS' || upper === 'IN PROGRESS') {
    return 'IN_PROGRESS';
  }
  if (upper === 'COMPLETED') {
    return 'COMPLETED';
  }
  return 'PLANNED';
}

function getNextInterventionStatus(
  current: InterventionStatus
): InterventionStatus | null {
  if (current === 'PLANNED') return 'IN_PROGRESS';
  if (current === 'IN_PROGRESS') return 'COMPLETED';
  return null;
}

function getInterventionBadgeClass(status: InterventionStatus): string {
  if (status === 'COMPLETED') {
    return 'bg-emerald-50 text-emerald-700 ring-emerald-200';
  }
  if (status === 'IN_PROGRESS') {
    return 'bg-indigo-50 text-indigo-700 ring-indigo-200';
  }
  return 'bg-slate-100 text-slate-700 ring-slate-200';
}

function getRiskBadgeClass(riskScore: number, falseClosureFlag: boolean): string {
  if (falseClosureFlag || riskScore >= 85) {
    return 'bg-rose-100 text-rose-800 ring-rose-200';
  }
  if (riskScore >= 70) {
    return 'bg-amber-100 text-amber-800 ring-amber-200';
  }
  return 'bg-sky-100 text-sky-800 ring-sky-200';
}

function toDateInputValue(isoString: string | null | undefined): string {
  if (!isoString) return '';
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(isoString);
  if (match) return match[1];
  const parsed = Date.parse(isoString);
  return Number.isNaN(parsed)
    ? ''
    : new Date(parsed).toISOString().slice(0, 10);
}

function dateInputToIso(dateStr: string): string | null {
  const trimmed = dateStr.trim();
  if (!trimmed) return null;
  const parsed = Date.parse(`${trimmed}T00:00:00Z`);
  return Number.isNaN(parsed) ? null : new Date(parsed).toISOString();
}

function formatDisplayDate(isoString: string | null | undefined): string {
  if (!isoString) return 'Not set';
  const parsed = Date.parse(isoString);
  return Number.isNaN(parsed) ? 'Not set' : new Date(parsed).toLocaleDateString();
}

interface InterventionEditDraft {
  status: InterventionStatus;
  startedDate: string;
  completedDate: string;
  rationale: string;
}

export function WorkspaceTab({
  clusters,
  grievances,
  interventions,
  selectedClusterId,
  onSelectCluster,
  actorRole,
  loading,
  refreshData,
}: WorkspaceTabProps) {
  const sortedClusters = useMemo(
    () => [...clusters].sort((a, b) => b.risk_score - a.risk_score),
    [clusters]
  );

  const selectedCluster = useMemo(
    () =>
      sortedClusters.find((c) => c.id === selectedClusterId) ??
      sortedClusters[0] ??
      null,
    [selectedClusterId, sortedClusters]
  );

  const [languageMode, setLanguageMode] = useState<BilingualMode>('en');
  const [feedbackNote, setFeedbackNote] = useState('');
  const [submittingReview, setSubmittingReview] = useState(false);

  const [newActionTitle, setNewActionTitle] = useState('');
  const [newAssignedDept, setNewAssignedDept] = useState('');
  const [newOfficerNotes, setNewOfficerNotes] = useState('');
  const [newStatus, setNewStatus] = useState<InterventionStatus>('PLANNED');
  const [newStartedDate, setNewStartedDate] = useState('');
  const [newCompletedDate, setNewCompletedDate] = useState('');
  const [submittingIntervention, setSubmittingIntervention] = useState(false);
  const [advancingId, setAdvancingId] = useState<string | null>(null);
  const [editingInterventionId, setEditingInterventionId] = useState<string | null>(
    null
  );
  const [editInterventionDraft, setEditInterventionDraft] =
    useState<InterventionEditDraft | null>(null);
  const [referenceNow, setReferenceNow] = useState<Date>(() => new Date());

  const [actionMessage, setActionMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const unassignedGrievances = useMemo(
    () => grievances.filter((g) => g.cluster_id === null),
    [grievances]
  );
  const unassignedCount = unassignedGrievances.length;

  const linkedGrievances = useMemo(
    () =>
      selectedCluster
        ? grievances.filter((g) => g.cluster_id === selectedCluster.id)
        : [],
    [grievances, selectedCluster]
  );

  const clusterInterventions = useMemo(
    () =>
      selectedCluster
        ? interventions.filter((i) => i.cluster_id === selectedCluster.id)
        : [],
    [interventions, selectedCluster]
  );

  const handleReviewDecision = useCallback(
    async (
      reviewStatus: 'accepted' | 'modified' | 'rejected',
      _actionLabel: string
    ) => {
      if (!selectedCluster) return;
      setSubmittingReview(true);
      setActionMessage(null);

      try {
        await reviewClusterWithAudit({
          clusterId: selectedCluster.id,
          reviewStatus,
          rationale: feedbackNote.trim() || null,
        });

        setFeedbackNote('');
        await refreshData();
        setActionMessage({
          type: 'success',
          text: `Updated review status to "${formatStatusLabel(reviewStatus)}" and logged atomically to audit trail.`,
        });
      } catch (err) {
        setActionMessage({
          type: 'error',
          text: err instanceof Error ? err.message : 'Failed to submit review.',
        });
      } finally {
        setSubmittingReview(false);
      }
    },
    [feedbackNote, refreshData, selectedCluster]
  );

  const handleAdvanceIntervention = useCallback(
    async (intervention: Intervention) => {
      if (!selectedCluster) return;
      const currentStatus = normalizeInterventionStatus(intervention.status);
      const nextStatus = getNextInterventionStatus(currentStatus);
      if (!nextStatus) return;

      setAdvancingId(intervention.id);
      setActionMessage(null);

      const nowIso = new Date().toISOString();
      const nextStartedAt =
        intervention.started_at ??
        (nextStatus === 'IN_PROGRESS' || nextStatus === 'COMPLETED'
          ? nowIso
          : null);
      const nextCompletedAt =
        nextStatus === 'COMPLETED'
          ? (intervention.completed_at ?? nowIso)
          : (intervention.completed_at ?? null);

      try {
        await saveInterventionWithAudit({
          interventionId: intervention.id,
          clusterId: selectedCluster.id,
          title: intervention.action_title,
          description: intervention.officer_notes ?? '',
          department: intervention.assigned_dept,
          status: nextStatus,
          rationale: null,
          startedAt: nextStartedAt,
          completedAt: nextCompletedAt,
        });

        setReferenceNow(new Date());
        await refreshData();
        setActionMessage({
          type: 'success',
          text: `Intervention moved to ${nextStatus} and logged atomically.`,
        });
      } catch (err) {
        setActionMessage({
          type: 'error',
          text:
            err instanceof Error
              ? err.message
              : 'Failed to advance intervention status.',
        });
      } finally {
        setAdvancingId(null);
      }
    },
    [refreshData, selectedCluster]
  );

  const handleSaveInterventionDates = useCallback(
    async (intervention: Intervention) => {
      if (!selectedCluster || !editInterventionDraft) return;
      const startedIso = dateInputToIso(editInterventionDraft.startedDate);
      const completedIso = dateInputToIso(editInterventionDraft.completedDate);

      if (
        startedIso &&
        completedIso &&
        Date.parse(completedIso) < Date.parse(startedIso)
      ) {
        setActionMessage({
          type: 'error',
          text: 'Completion date cannot be earlier than start date.',
        });
        return;
      }

      setAdvancingId(intervention.id);
      setActionMessage(null);

      try {
        await saveInterventionWithAudit({
          interventionId: intervention.id,
          clusterId: selectedCluster.id,
          title: intervention.action_title,
          description: intervention.officer_notes ?? '',
          department: intervention.assigned_dept,
          status: editInterventionDraft.status,
          rationale: editInterventionDraft.rationale.trim() || null,
          startedAt: startedIso,
          completedAt: completedIso,
        });

        setEditingInterventionId(null);
        setEditInterventionDraft(null);
        setReferenceNow(new Date());
        await refreshData();
        setActionMessage({
          type: 'success',
          text: 'Intervention dates and status saved atomically.',
        });
      } catch (err) {
        setActionMessage({
          type: 'error',
          text:
            err instanceof Error
              ? err.message
              : 'Failed updating intervention dates.',
        });
      } finally {
        setAdvancingId(null);
      }
    },
    [editInterventionDraft, refreshData, selectedCluster]
  );

  const handleCreateIntervention = useCallback(
    async (e: FormEvent) => {
      e.preventDefault();
      if (!selectedCluster) return;

      const actionTitle = newActionTitle.trim();
      const assignedDept =
        newAssignedDept.trim() || selectedCluster.department;
      const officerNotes = newOfficerNotes.trim();

      if (!actionTitle) {
        setActionMessage({
          type: 'error',
          text: 'Please enter a preventive action title before submitting.',
        });
        return;
      }

      const startedIso = dateInputToIso(newStartedDate);
      const completedIso = dateInputToIso(newCompletedDate);

      if (
        startedIso &&
        completedIso &&
        Date.parse(completedIso) < Date.parse(startedIso)
      ) {
        setActionMessage({
          type: 'error',
          text: 'Completion date cannot be earlier than start date.',
        });
        return;
      }

      setSubmittingIntervention(true);
      setActionMessage(null);

      try {
        await saveInterventionWithAudit({
          interventionId: null,
          clusterId: selectedCluster.id,
          title: actionTitle,
          description: officerNotes,
          department: assignedDept,
          status: newStatus,
          rationale: null,
          startedAt: startedIso,
          completedAt: completedIso,
        });

        setNewActionTitle('');
        setNewAssignedDept('');
        setNewOfficerNotes('');
        setNewStatus('PLANNED');
        setNewStartedDate('');
        setNewCompletedDate('');
        setReferenceNow(new Date());
        await refreshData();
        setActionMessage({
          type: 'success',
          text: 'New preventive intervention logged atomically in audit trail.',
        });
      } catch (err) {
        setActionMessage({
          type: 'error',
          text:
            err instanceof Error
              ? err.message
              : 'Failed to log new preventive action.',
        });
      } finally {
        setSubmittingIntervention(false);
      }
    },
    [
      newActionTitle,
      newAssignedDept,
      newCompletedDate,
      newOfficerNotes,
      newStartedDate,
      newStatus,
      refreshData,
      selectedCluster,
    ]
  );

  if (loading && sortedClusters.length === 0) {
    return (
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="h-96 animate-pulse rounded-xl border border-slate-200 bg-white p-5 lg:col-span-4" />
        <div className="h-96 animate-pulse rounded-xl border border-slate-200 bg-white p-5 lg:col-span-8" />
      </div>
    );
  }

  if (sortedClusters.length === 0 || !selectedCluster) {
    return (
      <div className="space-y-6">
        <UnassignedDiscoveryPanel
          unassignedGrievances={unassignedGrievances}
          refreshData={refreshData}
          onClusterCreated={onSelectCluster}
        />
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center shadow-xs">
          <Layers className="mx-auto h-8 w-8 text-slate-400" />
          <h3 className="mt-3 text-base font-semibold text-slate-900">
            No Root-Cause Clusters Available
          </h3>
          <p className="mt-1 text-sm text-slate-500">
            Seed or discover root-cause clusters from unassigned grievances
            above to inspect bilingual briefs and manage interventions.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <UnassignedDiscoveryPanel
        unassignedGrievances={unassignedGrievances}
        refreshData={refreshData}
        onClusterCreated={onSelectCluster}
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      {/* Left Column: Scrollable Cluster List */}
      <aside className="flex flex-col rounded-xl border border-slate-200 bg-white shadow-xs lg:col-span-4">
        <div className="border-b border-slate-200 px-4 py-3.5">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">
              Prioritized Root-Cause Clusters
            </h3>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
              {sortedClusters.length} total
            </span>
          </div>
          <p className="mt-0.5 text-xs text-slate-500">
            Sorted by risk score descending
            {unassignedCount > 0 ? ` • ${unassignedCount} unassigned pending review` : ''}
          </p>
        </div>

        <div className="max-h-[calc(100vh-15rem)] space-y-2.5 overflow-y-auto p-3">
          {sortedClusters.map((cluster) => {
            const isSelected = cluster.id === selectedCluster.id;
            const riskBadgeClass = getRiskBadgeClass(
              cluster.risk_score,
              cluster.false_closure_flag
            );

            return (
              <button
                key={cluster.id}
                type="button"
                onClick={() => {
                  onSelectCluster(cluster.id);
                  setActionMessage(null);
                }}
                className={`w-full rounded-lg border p-3.5 text-left transition-all ${
                  isSelected
                    ? 'border-indigo-500 bg-indigo-50/50 ring-2 ring-indigo-500/20'
                    : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/80'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold text-slate-900">
                      {cluster.district} — {cluster.block_ward}
                    </div>
                    <div className="mt-0.5 text-[11px] font-medium text-slate-500">
                      {cluster.department}
                    </div>
                  </div>
                  <span
                    className={`shrink-0 rounded-md px-2 py-0.5 text-xs font-bold ring-1 ${riskBadgeClass}`}
                  >
                    Risk {cluster.risk_score}
                  </span>
                </div>

                <p className="mt-2 line-clamp-2 text-xs font-medium text-slate-800">
                  {cluster.title}
                </p>

                <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                  <span
                    className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 ${getReviewStatusBadgeClass(
                      cluster.review_status
                    )}`}
                  >
                    {formatStatusLabel(cluster.review_status)}
                  </span>

                  {cluster.false_closure_flag && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-rose-600 px-2 py-0.5 text-[10px] font-semibold text-white shadow-2xs">
                      <AlertOctagon className="h-2.5 w-2.5" />
                      Force-Closure Signal
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </aside>

      {/* Right Detail Panel */}
      <section className="space-y-6 lg:col-span-8">
        {actionMessage && (
          <div
            role={actionMessage.type === 'error' ? 'alert' : 'status'}
            aria-live="polite"
            className={`flex items-center gap-2 rounded-xl border px-4 py-3 text-xs font-medium ${
              actionMessage.type === 'success'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                : 'border-rose-200 bg-rose-50 text-rose-900'
            }`}
          >
            {actionMessage.type === 'success' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            ) : (
              <ShieldAlert className="h-4 w-4 shrink-0 text-rose-600" />
            )}
            <span>{actionMessage.text}</span>
          </div>
        )}

        {/* Header + Bilingual Root-Cause Card */}
        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold tracking-wide text-indigo-700 uppercase">
                  {selectedCluster.district} • {selectedCluster.block_ward}
                </span>
                <span className="text-xs text-slate-400">•</span>
                <span className="text-xs font-medium text-slate-600">
                  {selectedCluster.department}
                </span>
              </div>
              <h2 className="text-xl font-semibold text-slate-900">
                {selectedCluster.title}
              </h2>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <span
                  className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${getReviewStatusBadgeClass(
                    selectedCluster.review_status
                  )}`}
                >
                  Review: {formatStatusLabel(selectedCluster.review_status)}
                </span>
                {selectedCluster.false_closure_flag && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-rose-600 px-2.5 py-0.5 text-xs font-semibold text-white">
                    <AlertOctagon className="h-3 w-3" />
                    Force-Closure Signal
                  </span>
                )}
              </div>
            </div>

            {/* Bilingual Toggle */}
            <div
              role="group"
              aria-label="Brief language selector"
              className="inline-flex shrink-0 items-center gap-1 self-start rounded-lg border border-slate-200 bg-slate-100 p-1"
            >
              <Languages className="ml-1.5 h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
              <button
                type="button"
                aria-pressed={languageMode === 'en'}
                onClick={() => setLanguageMode('en')}
                className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
                  languageMode === 'en'
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                English
              </button>
              <button
                type="button"
                aria-pressed={languageMode === 'hi'}
                onClick={() => setLanguageMode('hi')}
                className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
                  languageMode === 'hi'
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                हिंदी
              </button>
            </div>
          </div>

          {/* Cluster Key Metrics */}
          <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5">
              <div className="text-[11px] font-medium text-slate-500 uppercase">
                Risk Score
              </div>
              <div className="mt-0.5 text-lg font-bold text-slate-900">
                {selectedCluster.risk_score}/100
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5">
              <div className="text-[11px] font-medium text-slate-500 uppercase">
                Repeat Rate
              </div>
              <div className="mt-0.5 text-lg font-bold text-slate-900">
                {selectedCluster.repeat_rate}%
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5">
              <div className="text-[11px] font-medium text-slate-500 uppercase">
                7-Day Spike
              </div>
              <div className="mt-0.5 text-lg font-bold text-rose-700">
                +{selectedCluster.spike_pct}%
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5">
              <div className="text-[11px] font-medium text-slate-500 uppercase">
                Linked Tickets
              </div>
              <div className="mt-0.5 text-lg font-bold text-slate-900">
                {linkedGrievances.length}
              </div>
            </div>
          </div>

          {/* Root Cause Synthesis */}
          <div className="mt-5 rounded-lg border border-indigo-100 bg-indigo-50/40 p-4">
            <div className="flex items-center gap-1.5 text-xs font-semibold tracking-wide text-indigo-800 uppercase">
              <Sparkles className="h-3.5 w-3.5" />
              <span>
                {languageMode === 'en'
                  ? 'Root-Cause Synthesis (English)'
                  : 'मूल कारण विश्लेषण (हिंदी)'}
              </span>
            </div>
            <p className="mt-2 text-sm leading-relaxed text-slate-800">
              {languageMode === 'en'
                ? selectedCluster.root_cause_en
                : selectedCluster.root_cause_hi}
            </p>
          </div>
        </div>

        {/* Explainable Evidence Section */}
        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Quote className="h-4 w-4 text-indigo-600" />
              <h3 className="text-base font-semibold text-slate-900">
                Explainable Evidence & Redacted Citizen Snippets
              </h3>
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700">
              <FileText className="h-3.5 w-3.5 text-slate-500" />
              {linkedGrievances.length} linked grievance
              {linkedGrievances.length === 1 ? '' : 's'}
            </span>
          </div>

          <div className="mt-4 space-y-2.5">
            {(selectedCluster.evidence_quotes ?? []).length === 0 ? (
              <p className="text-xs text-slate-500">
                No redacted evidence quotes stored for this cluster.
              </p>
            ) : (
              selectedCluster.evidence_quotes.map((quote, idx) => (
                <blockquote
                  key={idx}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-sm leading-relaxed text-slate-700"
                >
                  “{quote}”
                </blockquote>
              ))
            )}
          </div>
        </div>

        {/* Recommended Preventive Intervention */}
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-6 shadow-xs">
          <div className="flex items-center gap-2 text-sm font-semibold text-emerald-900">
            <ClipboardList className="h-4 w-4 text-emerald-700" />
            <h3>Recommended Preventive Intervention</h3>
          </div>
          <p className="mt-2 text-sm leading-relaxed text-slate-800">
            {selectedCluster.recommended_action}
          </p>
        </div>

        {/* Officer Feedback Loop */}
        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                Officer Feedback & Validation Loop
              </h3>
              <p className="mt-0.5 text-xs text-slate-500">
                Acting as <strong className="text-slate-700">{actorRole}</strong>.
                All review decisions write an immutable record to audit logs.
              </p>
            </div>
          </div>

          <div className="mt-4">
            <label
              htmlFor="officer-feedback-note"
              className="block text-xs font-medium text-slate-700"
            >
              Review Note / Modification Rationale (optional)
            </label>
            <textarea
              id="officer-feedback-note"
              rows={2}
              value={feedbackNote}
              onChange={(e) => setFeedbackNote(e.target.value)}
              placeholder="e.g., Confirmed feeder valve failure during field inspection; dispatch order issued."
              className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 placeholder:text-slate-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none"
            />
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={submittingReview}
              onClick={() =>
                void handleReviewDecision('accepted', 'Accepted root cause')
              }
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white shadow-2xs transition-colors hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Check className="h-3.5 w-3.5" />
              <span>Accept Root Cause</span>
            </button>

            <button
              type="button"
              disabled={submittingReview}
              onClick={() =>
                void handleReviewDecision('modified', 'Marked modified')
              }
              className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3.5 py-2 text-xs font-semibold text-white shadow-2xs transition-colors hover:bg-amber-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Edit3 className="h-3.5 w-3.5" />
              <span>Mark Modified</span>
            </button>

            <button
              type="button"
              disabled={submittingReview}
              onClick={() =>
                void handleReviewDecision('rejected', 'Rejected root cause')
              }
              className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3.5 py-2 text-xs font-semibold text-white shadow-2xs transition-colors hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <XCircle className="h-3.5 w-3.5" />
              <span>Reject</span>
            </button>
          </div>
        </div>

        {/* Intervention Tracker */}
        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                Departmental Intervention Tracker
              </h3>
              <p className="mt-0.5 text-xs text-slate-500">
                Advance action status (PLANNED &rarr; IN_PROGRESS &rarr;
                COMPLETED) or log a new preventive action.
              </p>
            </div>
            <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">
              {clusterInterventions.length} tracked
            </span>
          </div>

          <div className="mt-4 space-y-3">
            {clusterInterventions.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-200 p-4 text-center text-xs text-slate-500">
                No interventions logged for this cluster yet. Use the form below
                to initiate one.
              </div>
            ) : (
              clusterInterventions.map((item) => {
                const normalizedStatus = normalizeInterventionStatus(item.status);
                const nextStatus = getNextInterventionStatus(normalizedStatus);
                const isEditingItem = editingInterventionId === item.id;
                const impact = computeInterventionImpact(
                  item,
                  linkedGrievances,
                  referenceNow
                );

                return (
                  <div
                    key={item.id}
                    className="space-y-3 rounded-lg border border-slate-200 bg-slate-50/70 p-4"
                  >
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ${getInterventionBadgeClass(
                              normalizedStatus
                            )}`}
                          >
                            {normalizedStatus}
                          </span>
                          <span className="text-xs font-medium text-slate-500">
                            {item.assigned_dept}
                          </span>
                        </div>
                        <p className="text-sm font-semibold text-slate-900">
                          {item.action_title}
                        </p>
                        {item.officer_notes && (
                          <p className="text-xs text-slate-600">
                            Note: {item.officer_notes}
                          </p>
                        )}
                        <div className="flex flex-wrap items-center gap-3 pt-1 text-[11px] text-slate-500">
                          <span className="inline-flex items-center gap-1">
                            <Calendar className="h-3 w-3 text-slate-400" />
                            Started:{' '}
                            <strong className="text-slate-700">
                              {formatDisplayDate(item.started_at)}
                            </strong>
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <Calendar className="h-3 w-3 text-slate-400" />
                            Completed:{' '}
                            <strong className="text-slate-700">
                              {formatDisplayDate(item.completed_at)}
                            </strong>
                          </span>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 self-start sm:self-center">
                        <button
                          type="button"
                          onClick={() => {
                            if (isEditingItem) {
                              setEditingInterventionId(null);
                              setEditInterventionDraft(null);
                            } else {
                              setEditingInterventionId(item.id);
                              setEditInterventionDraft({
                                status: normalizedStatus,
                                startedDate: toDateInputValue(item.started_at),
                                completedDate: toDateInputValue(
                                  item.completed_at
                                ),
                                rationale: '',
                              });
                            }
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          <Edit3 className="h-3 w-3" />
                          <span>
                            {isEditingItem ? 'Cancel' : 'Edit Dates'}
                          </span>
                        </button>

                        {nextStatus ? (
                          <button
                            type="button"
                            disabled={advancingId === item.id}
                            onClick={() => void handleAdvanceIntervention(item)}
                            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white shadow-2xs transition-colors hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60"
                          >
                            <span>
                              {advancingId === item.id
                                ? 'Updating...'
                                : `Move to ${nextStatus}`}
                            </span>
                            <ArrowRight className="h-3.5 w-3.5" />
                          </button>
                        ) : (
                          <span className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-emerald-100 px-3 py-1.5 text-xs font-semibold text-emerald-800">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Completed
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Inline Date & Status Editor */}
                    {isEditingItem && editInterventionDraft && (
                      <div className="grid grid-cols-1 gap-3 rounded-lg border border-indigo-200 bg-white p-3.5 sm:grid-cols-3">
                        <div>
                          <label
                            htmlFor={`edit-status-${item.id}`}
                            className="block text-[11px] font-medium text-slate-700"
                          >
                            Status
                          </label>
                          <select
                            id={`edit-status-${item.id}`}
                            value={editInterventionDraft.status}
                            onChange={(e) =>
                              setEditInterventionDraft({
                                ...editInterventionDraft,
                                status: e.target.value as InterventionStatus,
                              })
                            }
                            className="mt-1 w-full rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-800 focus:border-indigo-500 focus:outline-none"
                          >
                            <option value="PLANNED">PLANNED</option>
                            <option value="IN_PROGRESS">IN_PROGRESS</option>
                            <option value="COMPLETED">COMPLETED</option>
                          </select>
                        </div>

                        <div>
                          <label
                            htmlFor={`edit-started-${item.id}`}
                            className="block text-[11px] font-medium text-slate-700"
                          >
                            Start Date
                          </label>
                          <input
                            id={`edit-started-${item.id}`}
                            type="date"
                            value={editInterventionDraft.startedDate}
                            onChange={(e) =>
                              setEditInterventionDraft({
                                ...editInterventionDraft,
                                startedDate: e.target.value,
                              })
                            }
                            className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-slate-800 focus:border-indigo-500 focus:outline-none"
                          />
                        </div>

                        <div>
                          <label
                            htmlFor={`edit-completed-${item.id}`}
                            className="block text-[11px] font-medium text-slate-700"
                          >
                            Completion Date
                          </label>
                          <input
                            id={`edit-completed-${item.id}`}
                            type="date"
                            value={editInterventionDraft.completedDate}
                            onChange={(e) =>
                              setEditInterventionDraft({
                                ...editInterventionDraft,
                                completedDate: e.target.value,
                              })
                            }
                            className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-slate-800 focus:border-indigo-500 focus:outline-none"
                          />
                        </div>

                        <div className="sm:col-span-2">
                          <label
                            htmlFor={`edit-rationale-${item.id}`}
                            className="block text-[11px] font-medium text-slate-700"
                          >
                            Update Rationale (optional)
                          </label>
                          <input
                            id={`edit-rationale-${item.id}`}
                            type="text"
                            value={editInterventionDraft.rationale}
                            onChange={(e) =>
                              setEditInterventionDraft({
                                ...editInterventionDraft,
                                rationale: e.target.value,
                              })
                            }
                            placeholder="e.g., Backdated field commissioning date"
                            className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-slate-800 focus:border-indigo-500 focus:outline-none"
                          />
                        </div>

                        <div className="flex items-end justify-end">
                          <button
                            type="button"
                            disabled={advancingId === item.id}
                            onClick={() =>
                              void handleSaveInterventionDates(item)
                            }
                            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:opacity-60"
                          >
                            <Check className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Save Dates &amp; Status</span>
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Observed Post-Intervention Trend (Before vs. After) */}
                    <div className="rounded-lg border border-slate-200 bg-white p-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold tracking-wide text-slate-700 uppercase">
                          Observed Post-Intervention Trend (Before vs. After)
                        </span>

                        {impact.status === 'insufficient_data' ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800 ring-1 ring-amber-200">
                            <Info className="h-3 w-3" />
                            Insufficient data
                          </span>
                        ) : impact.trend === 'decreased' ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800 ring-1 ring-emerald-200">
                            <TrendingDown className="h-3 w-3" />
                            Observed Decrease ({impact.deltaCount}
                            {impact.percentChange !== null
                              ? `, ${impact.percentChange.toFixed(1)}%`
                              : ''}
                            )
                          </span>
                        ) : impact.trend === 'increased' ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2.5 py-0.5 text-[11px] font-semibold text-rose-800 ring-1 ring-rose-200">
                            <TrendingUp className="h-3 w-3" />
                            Observed Increase (+{impact.deltaCount}
                            {impact.percentChange !== null
                              ? `, +${impact.percentChange.toFixed(1)}%`
                              : ''}
                            )
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-700 ring-1 ring-slate-200">
                            <Minus className="h-3 w-3" />
                            Observed Stable (0, 0.0%)
                          </span>
                        )}
                      </div>

                      {impact.status === 'insufficient_data' ? (
                        <p className="mt-2 text-xs text-slate-600">
                          {impact.reason}
                        </p>
                      ) : (
                        <div className="mt-2.5 space-y-2">
                          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                            <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
                              <div className="text-[11px] font-medium text-slate-500">
                                Before ({impact.windowDays} days)
                              </div>
                              <div className="mt-0.5 font-semibold text-slate-900">
                                {impact.beforeCount} complaint
                                {impact.beforeCount === 1 ? '' : 's'} (
                                {impact.beforeDailyRate.toFixed(2)}/day)
                              </div>
                            </div>
                            <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
                              <div className="text-[11px] font-medium text-slate-500">
                                After ({impact.windowDays} days)
                              </div>
                              <div className="mt-0.5 font-semibold text-slate-900">
                                {impact.afterCount} complaint
                                {impact.afterCount === 1 ? '' : 's'} (
                                {impact.afterDailyRate.toFixed(2)}/day)
                              </div>
                            </div>
                          </div>

                          <p className="text-[11px] italic text-slate-500">
                            Observed change only (correlational) — compares
                            equal pre/post grievance windows and does not prove
                            causation without field verification.
                          </p>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Log New Preventive Action Form */}
          <form
            onSubmit={(e) => void handleCreateIntervention(e)}
            className="mt-6 rounded-lg border border-slate-200 bg-slate-50/60 p-4"
          >
            <h4 className="text-xs font-semibold tracking-wide text-slate-700 uppercase">
              Log New Preventive Action
            </h4>
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label
                  htmlFor="new-action-title"
                  className="block text-xs font-medium text-slate-700"
                >
                  Action Title
                </label>
                <input
                  id="new-action-title"
                  type="text"
                  required
                  value={newActionTitle}
                  onChange={(e) => setNewActionTitle(e.target.value)}
                  placeholder="e.g., Deploy portable chlorinator and replace booster NRV"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 placeholder:text-slate-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="new-assigned-dept"
                  className="block text-xs font-medium text-slate-700"
                >
                  Assigned Department
                </label>
                <input
                  id="new-assigned-dept"
                  type="text"
                  value={newAssignedDept}
                  onChange={(e) => setNewAssignedDept(e.target.value)}
                  placeholder={selectedCluster.department}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 placeholder:text-slate-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="new-officer-notes"
                  className="block text-xs font-medium text-slate-700"
                >
                  Officer Notes (optional)
                </label>
                <input
                  id="new-officer-notes"
                  type="text"
                  value={newOfficerNotes}
                  onChange={(e) => setNewOfficerNotes(e.target.value)}
                  placeholder="Timeline, field unit, or SLA target"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 placeholder:text-slate-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="new-intervention-status"
                  className="block text-xs font-medium text-slate-700"
                >
                  Initial Status
                </label>
                <select
                  id="new-intervention-status"
                  value={newStatus}
                  onChange={(e) => {
                    const next = e.target.value as InterventionStatus;
                    setNewStatus(next);
                    const today = new Date().toISOString().slice(0, 10);
                    if (next === 'IN_PROGRESS' && !newStartedDate) {
                      setNewStartedDate(today);
                    } else if (next === 'COMPLETED') {
                      if (!newStartedDate) setNewStartedDate(today);
                      if (!newCompletedDate) setNewCompletedDate(today);
                    }
                  }}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none"
                >
                  <option value="PLANNED">PLANNED</option>
                  <option value="IN_PROGRESS">IN_PROGRESS</option>
                  <option value="COMPLETED">COMPLETED</option>
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="new-started-date"
                    className="block text-xs font-medium text-slate-700"
                  >
                    Start Date (optional)
                  </label>
                  <input
                    id="new-started-date"
                    type="date"
                    value={newStartedDate}
                    onChange={(e) => setNewStartedDate(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="new-completed-date"
                    className="block text-xs font-medium text-slate-700"
                  >
                    Completion Date (optional)
                  </label>
                  <input
                    id="new-completed-date"
                    type="date"
                    value={newCompletedDate}
                    onChange={(e) => setNewCompletedDate(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none"
                  />
                </div>
              </div>
            </div>

            <div className="mt-3 flex justify-end">
              <button
                type="submit"
                disabled={submittingIntervention}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white shadow-2xs transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>
                  {submittingIntervention
                    ? 'Saving...'
                    : 'Log Preventive Action'}
                </span>
              </button>
            </div>
          </form>
        </div>
      </section>
      </div>
    </div>
  );
}

export default WorkspaceTab;
