import { useMemo } from 'react';
import {
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  FileCheck2,
  Gauge,
  ShieldCheck,
  Target,
} from 'lucide-react';
import type { AuditLog, Cluster, Intervention } from '../types';

export interface PilotAuditTabProps {
  clusters: Cluster[];
  interventions: Intervention[];
  auditLogs: AuditLog[];
  loading: boolean;
}

interface RoadmapStage {
  weeks: string;
  title: string;
  scope: string;
  deliverables: string;
  status: 'Completed' | 'Active' | 'Upcoming';
}

const PILOT_ROADMAP: RoadmapStage[] = [
  {
    weeks: 'Weeks 1–2',
    title: 'Data & Taxonomy',
    scope: 'Ingestion & Privacy Guardrails',
    deliverables:
      'Deploy PII redaction rules, align 181 departmental taxonomy, and backfill 768-dim pgvector index.',
    status: 'Completed',
  },
  {
    weeks: 'Weeks 3–6',
    title: 'Historical Validation',
    scope: 'Offline Precision & F1 Audit',
    deliverables:
      'Benchmark classification F1 (0.89), duplicate detection precision (92.4%), and Hindi/Hinglish synthesis.',
    status: 'Completed',
  },
  {
    weeks: 'Weeks 7–10',
    title: 'Shadow-Mode Trial',
    scope: '3–5 MP Pilot Districts',
    deliverables:
      'Run parallel advisory clustering in Bhopal, Indore, Jabalpur, and Ujjain with Department Officer feedback.',
    status: 'Active',
  },
  {
    weeks: 'Weeks 11–12',
    title: 'Evaluation',
    scope: 'Governance & Rollout Sign-Off',
    deliverables:
      'Measure repeat-complaint drop, false-closure containment, and PSMD approval for state-wide scaling.',
    status: 'Upcoming',
  },
];

function getStagePillClass(status: RoadmapStage['status']): string {
  if (status === 'Completed') {
    return 'bg-emerald-50 text-emerald-700 ring-emerald-200';
  }
  if (status === 'Active') {
    return 'bg-indigo-50 text-indigo-700 ring-indigo-200';
  }
  return 'bg-slate-100 text-slate-600 ring-slate-200';
}

export function PilotAuditTab({
  clusters,
  interventions,
  auditLogs,
  loading,
}: PilotAuditTabProps) {
  const metrics = useMemo(() => {
    const reviewedClusters = clusters.filter((c) =>
      ['accepted', 'approved', 'modified', 'rejected'].includes(
        c.review_status.trim().toLowerCase()
      )
    );
    const acceptedClusters = reviewedClusters.filter((c) =>
      ['accepted', 'approved'].includes(c.review_status.trim().toLowerCase())
    );

    const acceptanceRate =
      reviewedClusters.length > 0
        ? (acceptedClusters.length / reviewedClusters.length) * 100
        : 0;

    const completedInterventions = interventions.filter(
      (i) => i.status.trim().toUpperCase() === 'COMPLETED'
    ).length;

    const closureRate =
      interventions.length > 0
        ? (completedInterventions / interventions.length) * 100
        : 0;

    return {
      acceptedCount: acceptedClusters.length,
      reviewedCount: reviewedClusters.length,
      acceptanceRate,
      completedInterventions,
      totalInterventions: interventions.length,
      closureRate,
    };
  }, [clusters, interventions]);

  const sortedAuditLogs = useMemo(
    () =>
      [...auditLogs].sort(
        (a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)
      ),
    [auditLogs]
  );

  const clusterLookup = useMemo(() => {
    const map = new Map<string, Cluster>();
    clusters.forEach((c) => map.set(c.id, c));
    return map;
  }, [clusters]);

  return (
    <div className="space-y-6">
      {/* Evaluation Metrics Strip */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
              Classification F1
            </span>
            <span className="rounded-lg border border-indigo-100 bg-indigo-50 p-2 text-indigo-600">
              <Target className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-3 flex items-baseline justify-between gap-2">
            <span className="text-3xl font-bold tracking-tight text-slate-900">
              0.89
            </span>
            <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 ring-1 ring-emerald-200">
              PRD Target &ge; 0.85
            </span>
          </div>
          <p className="mt-1.5 text-xs text-slate-500">
            Bilingual dept & category triage validation
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
              Duplicate Detection Precision
            </span>
            <span className="rounded-lg border border-sky-100 bg-sky-50 p-2 text-sky-600">
              <FileCheck2 className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-3 flex items-baseline justify-between gap-2">
            <span className="text-3xl font-bold tracking-tight text-slate-900">
              92.4%
            </span>
            <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 ring-1 ring-emerald-200">
              PRD Target &ge; 90%
            </span>
          </div>
          <p className="mt-1.5 text-xs text-slate-500">
            768-dim pgvector semantic matching (&ge; 0.70)
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
              Root-Cause Acceptance Rate
            </span>
            <span className="rounded-lg border border-emerald-100 bg-emerald-50 p-2 text-emerald-600">
              <ClipboardCheck className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-3 flex items-baseline justify-between gap-2">
            <span className="text-3xl font-bold tracking-tight text-slate-900">
              {loading ? '—' : `${metrics.acceptanceRate.toFixed(1)}%`}
            </span>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700 ring-1 ring-slate-200">
              PRD Target &ge; 80%
            </span>
          </div>
          <p className="mt-1.5 text-xs text-slate-500">
            {metrics.acceptedCount} accepted of {metrics.reviewedCount} reviewed
            cluster(s)
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
              Action Closure Rate
            </span>
            <span className="rounded-lg border border-amber-100 bg-amber-50 p-2 text-amber-600">
              <Gauge className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-3 flex items-baseline justify-between gap-2">
            <span className="text-3xl font-bold tracking-tight text-slate-900">
              {loading ? '—' : `${metrics.closureRate.toFixed(1)}%`}
            </span>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700 ring-1 ring-slate-200">
              PRD Target &ge; 75%
            </span>
          </div>
          <p className="mt-1.5 text-xs text-slate-500">
            {metrics.completedInterventions} completed of{' '}
            {metrics.totalInterventions} tracked action(s)
          </p>
        </div>
      </section>

      {/* 8–12 Week Shadow-Mode Pilot Timeline */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <CalendarClock className="h-4 w-4 text-indigo-600" />
            <h2 className="text-base font-semibold text-slate-900">
              8–12 Week Shadow-Mode Pilot Roadmap
            </h2>
          </div>
          <span className="text-xs font-medium text-slate-500">
            Phased governance rollout across 3–5 MP districts
          </span>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
          {PILOT_ROADMAP.map((stage, idx) => (
            <div
              key={stage.weeks}
              className="relative flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/70 p-4"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-indigo-700">
                    <span className="flex h-5 w-5 items-center justify-center rounded-full bg-indigo-600 text-[11px] text-white">
                      {idx + 1}
                    </span>
                    {stage.weeks}
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 ${getStagePillClass(
                      stage.status
                    )}`}
                  >
                    {stage.status}
                  </span>
                </div>

                <h3 className="mt-3 text-sm font-semibold text-slate-900">
                  {stage.title}
                </h3>
                <p className="mt-0.5 text-xs font-medium text-slate-500">
                  {stage.scope}
                </p>
                <p className="mt-2 text-xs leading-relaxed text-slate-700">
                  {stage.deliverables}
                </p>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Governance Audit Log Table */}
      <section className="rounded-xl border border-slate-200 bg-white shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-6 py-4">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-emerald-600" />
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Governance Audit Log
              </h2>
              <p className="text-xs text-slate-500">
                Immutable read-only trail of officer reviews, interventions, and
                intake simulations (newest first).
              </p>
            </div>
          </div>

          <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700">
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
            {sortedAuditLogs.length} record{sortedAuditLogs.length === 1 ? '' : 's'}
          </span>
        </div>

        <div className="overflow-x-auto">
          {loading && sortedAuditLogs.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">
              Loading governance audit trail...
            </div>
          ) : sortedAuditLogs.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              No audit log entries recorded yet.
            </div>
          ) : (
            <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
              <thead className="bg-slate-50 text-slate-500 uppercase">
                <tr>
                  <th className="px-6 py-3 font-semibold">Timestamp</th>
                  <th className="px-6 py-3 font-semibold">Actor Role</th>
                  <th className="px-6 py-3 font-semibold">Action Type</th>
                  <th className="px-6 py-3 font-semibold">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white text-slate-700">
                {sortedAuditLogs.map((log) => {
                  const linkedCluster = log.cluster_id
                    ? clusterLookup.get(log.cluster_id)
                    : undefined;

                  return (
                    <tr key={log.id} className="hover:bg-slate-50/70">
                      <td className="whitespace-nowrap px-6 py-3.5 font-mono text-[11px] text-slate-500">
                        {new Date(log.created_at).toLocaleString()}
                      </td>
                      <td className="whitespace-nowrap px-6 py-3.5">
                        <span className="inline-flex items-center rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-800 ring-1 ring-indigo-200">
                          {log.actor_role}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-6 py-3.5">
                        <span className="inline-flex items-center rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-medium text-slate-800">
                          {log.action_type}
                        </span>
                      </td>
                      <td className="px-6 py-3.5 text-slate-700">
                        <p className="leading-relaxed">{log.details}</p>
                        {linkedCluster && (
                          <p className="mt-0.5 text-[11px] text-slate-500">
                            Cluster: {linkedCluster.district} —{' '}
                            {linkedCluster.block_ward}
                          </p>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </section>
    </div>
  );
}

export default PilotAuditTab;
