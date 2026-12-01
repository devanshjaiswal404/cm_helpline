import { useCallback, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  Database,
  FlaskConical,
  Layers,
  Loader2,
  Play,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import {
  LABELLED_EVAL_SET,
  type LabelledEvalSample,
} from '../data/labelledEvalSet';
import {
  computeVectorNorm,
  cosineSimilarityWithNorms,
} from '../lib/discovery';
import {
  canonicalizeCategory,
  canonicalizeDepartment,
  computeClassificationMetrics,
  computeLinkageMetrics,
  type ClassificationMetricsResult,
  type LinkageMetricsResult,
} from '../lib/evaluation';
import { analyzeIncomingGrievance, getEmbedding } from '../lib/gemini';
import { CLUSTER_MATCH_THRESHOLD } from '../lib/matching';
import { matchGrievancesByEmbedding } from '../services/grievanceService';
import type { AuditLog, Cluster, Grievance, Intervention } from '../types';

export interface PilotAuditTabProps {
  clusters: Cluster[];
  grievances: Grievance[];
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

interface SampleEvaluationRow {
  sample: LabelledEvalSample;
  predictedDepartment: string;
  rawPredictedDepartment: string;
  departmentPass: boolean;
  predictedCategory: string;
  rawPredictedCategory: string;
  categoryPass: boolean;
  expectedLinked: boolean;
  predictedLinked: boolean;
  topSimilarity: number | null;
  linkagePass: boolean;
  allPass: boolean;
}

interface EvaluationReport {
  evaluatedAt: string;
  sampleCount: number;
  linkageMode: 'supabase_clusters' | 'leave_one_out_reference';
  departmentMetrics: ClassificationMetricsResult;
  categoryMetrics: ClassificationMetricsResult;
  linkageMetrics: LinkageMetricsResult;
  samples: SampleEvaluationRow[];
}

const PILOT_ROADMAP: RoadmapStage[] = [
  {
    weeks: 'Weeks 1–2',
    title: 'Data & Taxonomy',
    scope: 'Ingestion & Privacy Guardrails',
    deliverables:
      'Deploy local PII redaction rules, align 181 departmental taxonomy, and backfill 768-dim pgvector index.',
    status: 'Completed',
  },
  {
    weeks: 'Weeks 3–6',
    title: 'Historical Validation',
    scope: 'Offline Labelled Benchmark',
    deliverables:
      'Measure department/category Macro F1, semantic linkage Precision/Recall/F1, and bilingual synthesis quality.',
    status: 'Completed',
  },
  {
    weeks: 'Weeks 7–10',
    title: 'Shadow-Mode Trial',
    scope: '3–5 MP Pilot Districts',
    deliverables:
      'Run parallel advisory clustering across pilot districts with Department Officers and PSMD Analysts.',
    status: 'Active',
  },
  {
    weeks: 'Weeks 11–12',
    title: 'Evaluation',
    scope: 'Governance & Rollout Sign-Off',
    deliverables:
      'Review officer acceptance rate, before/after intervention trends, and PSMD approval for state scaling.',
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

function formatPct(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}

function formatAuditDetails(details: AuditLog['details']): string {
  if (typeof details === 'string') {
    return details;
  }
  if (details && typeof details === 'object') {
    if (
      typeof details.summary === 'string' &&
      details.summary.trim().length > 0
    ) {
      return details.summary;
    }
    try {
      return JSON.stringify(details);
    } catch {
      return '';
    }
  }
  return '';
}

export function PilotAuditTab({
  clusters,
  grievances,
  interventions,
  auditLogs,
  loading,
}: PilotAuditTabProps) {
  const [evaluating, setEvaluating] = useState(false);
  const [evalProgress, setEvalProgress] = useState<{
    current: number;
    total: number;
    sampleId: string;
  } | null>(null);
  const [evalError, setEvalError] = useState<string | null>(null);
  const [evalReport, setEvalReport] = useState<EvaluationReport | null>(null);
  const [showSampleBreakdown, setShowSampleBreakdown] = useState(true);

  const telemetry = useMemo(() => {
    const totalGrievances = grievances.length;
    const clusteredCount = grievances.filter((g) => g.cluster_id !== null).length;
    const unassignedCount = totalGrievances - clusteredCount;
    const clusteredPct =
      totalGrievances > 0 ? (clusteredCount / totalGrievances) * 100 : null;

    let acceptedCount = 0;
    let modifiedCount = 0;
    let rejectedCount = 0;
    let pendingCount = 0;

    for (const cluster of clusters) {
      const st = cluster.review_status.trim().toLowerCase();
      if (st === 'accepted' || st === 'approved') acceptedCount += 1;
      else if (st === 'modified') modifiedCount += 1;
      else if (st === 'rejected') rejectedCount += 1;
      else pendingCount += 1;
    }

    const reviewedCount = acceptedCount + modifiedCount + rejectedCount;
    const acceptanceRate =
      reviewedCount > 0 ? (acceptedCount / reviewedCount) * 100 : null;

    const completedInterventions = interventions.filter((i) =>
      ['COMPLETED', 'VERIFIED'].includes(i.status.trim().toUpperCase())
    ).length;

    return {
      totalGrievances,
      clusteredCount,
      unassignedCount,
      clusteredPct,
      totalClusters: clusters.length,
      acceptedCount,
      modifiedCount,
      rejectedCount,
      pendingCount,
      reviewedCount,
      acceptanceRate,
      totalInterventions: interventions.length,
      completedInterventions,
      totalAuditLogs: auditLogs.length,
    };
  }, [auditLogs.length, clusters, grievances, interventions]);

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

  const handleRunEvaluation = useCallback(async () => {
    setEvaluating(true);
    setEvalError(null);
    setEvalProgress({
      current: 0,
      total: LABELLED_EVAL_SET.length,
      sampleId: LABELLED_EVAL_SET[0].id,
    });

    try {
      const hasReferenceClusters =
        clusters.some(
          (c) =>
            c.district.toLowerCase() === 'bhopal' &&
            (c.department.toLowerCase().includes('phe') ||
              c.department.toLowerCase().includes('water'))
        ) &&
        clusters.some(
          (c) =>
            c.district.toLowerCase() === 'indore' &&
            (c.department.toLowerCase().includes('energy') ||
              c.department.toLowerCase().includes('discom'))
        ) &&
        clusters.some(
          (c) =>
            c.district.toLowerCase() === 'ujjain' &&
            (c.department.toLowerCase().includes('urban') ||
              c.department.toLowerCase().includes('municipal'))
        );

      const useSupabaseClusters =
        telemetry.clusteredCount > 0 && hasReferenceClusters;
      const linkageMode: EvaluationReport['linkageMode'] = useSupabaseClusters
        ? 'supabase_clusters'
        : 'leave_one_out_reference';

      const intermediate: Array<{
        sample: LabelledEvalSample;
        rawDept: string;
        predDept: string;
        rawCat: string;
        predCat: string;
        embedding: number[];
        norm: number;
        rpcPredictedLinked: boolean;
        rpcTopSimilarity: number | null;
      }> = [];

      for (let i = 0; i < LABELLED_EVAL_SET.length; i++) {
        const sample = LABELLED_EVAL_SET[i];
        setEvalProgress({
          current: i + 1,
          total: LABELLED_EVAL_SET.length,
          sampleId: sample.id,
        });

        const [analysis, embedding] = await Promise.all([
          analyzeIncomingGrievance(sample.text),
          getEmbedding(sample.text),
        ]);

        let rpcPredictedLinked = false;
        let rpcTopSimilarity: number | null = null;

        if (useSupabaseClusters) {
          const matches = await matchGrievancesByEmbedding(
            embedding,
            CLUSTER_MATCH_THRESHOLD,
            5
          );
          const qualifying = matches
            .filter(
              (m) =>
                m.cluster_id !== null &&
                Number.isFinite(m.similarity) &&
                m.similarity >= CLUSTER_MATCH_THRESHOLD
            )
            .sort((a, b) => b.similarity - a.similarity);

          rpcTopSimilarity =
            matches.length > 0 && Number.isFinite(matches[0].similarity)
              ? matches[0].similarity
              : null;
          rpcPredictedLinked = qualifying.length > 0;
        }

        intermediate.push({
          sample,
          rawDept: analysis.department,
          predDept: canonicalizeDepartment(analysis.department),
          rawCat: analysis.category,
          predCat: canonicalizeCategory(analysis.category),
          embedding,
          norm: computeVectorNorm(embedding),
          rpcPredictedLinked,
          rpcTopSimilarity,
        });
      }

      const sampleRows: SampleEvaluationRow[] = intermediate.map((item, idx) => {
        let predictedLinked = item.rpcPredictedLinked;
        let topSimilarity = item.rpcTopSimilarity;

        if (!useSupabaseClusters) {
          let maxSim = 0;
          for (let j = 0; j < intermediate.length; j++) {
            if (j === idx) continue;
            if (intermediate[j].sample.expected_cluster_topic === null) continue;
            const sim = cosineSimilarityWithNorms(
              item.embedding,
              item.norm,
              intermediate[j].embedding,
              intermediate[j].norm
            );
            if (sim > maxSim) maxSim = sim;
          }
          topSimilarity = maxSim;
          predictedLinked = maxSim >= CLUSTER_MATCH_THRESHOLD;
        }

        const expectedLinked = item.sample.expected_cluster_topic !== null;
        const departmentPass =
          item.predDept === item.sample.expected_department;
        const categoryPass = item.predCat === item.sample.expected_category;
        const linkagePass = predictedLinked === expectedLinked;

        return {
          sample: item.sample,
          predictedDepartment: item.predDept,
          rawPredictedDepartment: item.rawDept,
          departmentPass,
          predictedCategory: item.predCat,
          rawPredictedCategory: item.rawCat,
          categoryPass,
          expectedLinked,
          predictedLinked,
          topSimilarity,
          linkagePass,
          allPass: departmentPass && categoryPass && linkagePass,
        };
      });

      const departmentMetrics = computeClassificationMetrics(
        sampleRows.map((r) => r.predictedDepartment),
        sampleRows.map((r) => r.sample.expected_department)
      );

      const categoryMetrics = computeClassificationMetrics(
        sampleRows.map((r) => r.predictedCategory),
        sampleRows.map((r) => r.sample.expected_category)
      );

      const linkageMetrics = computeLinkageMetrics(
        sampleRows.map((r) => r.predictedLinked),
        sampleRows.map((r) => r.expectedLinked)
      );

      setEvalReport({
        evaluatedAt: new Date().toISOString(),
        sampleCount: sampleRows.length,
        linkageMode,
        departmentMetrics,
        categoryMetrics,
        linkageMetrics,
        samples: sampleRows,
      });
    } catch (err) {
      setEvalError(
        err instanceof Error
          ? err.message
          : 'Failed running labelled evaluation benchmark.'
      );
    } finally {
      setEvaluating(false);
      setEvalProgress(null);
    }
  }, [clusters, telemetry.clusteredCount]);

  return (
    <div className="space-y-6">
      {/* Section A — Live Pilot Telemetry (Computed from Supabase) */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Database className="h-4 w-4 text-indigo-600" />
            <h2 className="text-base font-semibold text-slate-900">
              Section A — Live Pilot Telemetry (Computed from Supabase)
            </h2>
          </div>
          <span className="text-xs text-slate-500">
            Derived strictly from live operational database rows
          </span>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
                Total Grievances Ingested
              </span>
              <span className="rounded-lg border border-sky-100 bg-sky-50 p-2 text-sky-600">
                <Activity className="h-4 w-4" />
              </span>
            </div>
            <div className="mt-3 text-3xl font-bold tracking-tight text-slate-900">
              {loading ? '—' : telemetry.totalGrievances}
            </div>
            <p className="mt-1.5 text-xs text-slate-500">
              {loading
                ? 'Loading...'
                : `Across ${telemetry.totalClusters} active cluster(s)`}
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
                Clustered vs. Unassigned Split
              </span>
              <span className="rounded-lg border border-indigo-100 bg-indigo-50 p-2 text-indigo-600">
                <Layers className="h-4 w-4" />
              </span>
            </div>
            <div className="mt-3 text-2xl font-bold tracking-tight text-slate-900">
              {loading
                ? '—'
                : telemetry.clusteredPct === null
                  ? 'Insufficient data'
                  : `${telemetry.clusteredPct.toFixed(1)}% clustered`}
            </div>
            <p className="mt-1.5 text-xs text-slate-500">
              {telemetry.clusteredCount} linked &bull;{' '}
              {telemetry.unassignedCount} unassigned (cluster_id = null)
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
                Officer Cluster Review Breakdown
              </span>
              <span className="rounded-lg border border-emerald-100 bg-emerald-50 p-2 text-emerald-600">
                <ClipboardCheck className="h-4 w-4" />
              </span>
            </div>
            <div className="mt-3 text-2xl font-bold tracking-tight text-slate-900">
              {loading
                ? '—'
                : telemetry.acceptanceRate === null
                  ? 'Insufficient data'
                  : `${telemetry.acceptanceRate.toFixed(1)}% accepted`}
            </div>
            <p className="mt-1.5 text-xs text-slate-500">
              {telemetry.acceptedCount} accepted &bull; {telemetry.modifiedCount}{' '}
              modified &bull; {telemetry.rejectedCount} rejected &bull;{' '}
              {telemetry.pendingCount} pending
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
                Total Immutable Audit Events
              </span>
              <span className="rounded-lg border border-amber-100 bg-amber-50 p-2 text-amber-600">
                <ShieldCheck className="h-4 w-4" />
              </span>
            </div>
            <div className="mt-3 text-3xl font-bold tracking-tight text-slate-900">
              {loading ? '—' : telemetry.totalAuditLogs}
            </div>
            <p className="mt-1.5 text-xs text-slate-500">
              {telemetry.totalInterventions === 0
                ? '0 interventions tracked'
                : `${telemetry.completedInterventions}/${telemetry.totalInterventions} interventions completed`}
            </p>
          </div>
        </div>
      </section>

      {/* Section B — Model Evaluation Benchmark (PRD Targets vs. Measured Results) */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <FlaskConical className="h-4 w-4 text-indigo-600" />
              <h2 className="text-base font-semibold text-slate-900">
                Section B — Model Evaluation Benchmark (PRD Targets vs. Measured
                Results)
              </h2>
            </div>
            <p className="mt-1 text-xs text-slate-600">
              Separates PRD pilot design targets from live benchmark runs on
              the 12-sample bilingual ground-truth set (no fabricated metrics).
            </p>
          </div>

          <button
            type="button"
            disabled={evaluating}
            onClick={() => void handleRunEvaluation()}
            className="inline-flex shrink-0 items-center gap-2 self-start rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-2xs transition-colors hover:bg-indigo-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:cursor-not-allowed disabled:opacity-60 sm:self-center"
          >
            {evaluating ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                <span>
                  {evalProgress
                    ? `Evaluating ${evalProgress.current} / ${evalProgress.total} (${evalProgress.sampleId})...`
                    : 'Running Evaluation...'}
                </span>
              </>
            ) : (
              <>
                <Play className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Run Labelled Evaluation (12 Samples)</span>
              </>
            )}
          </button>
        </div>

        {evaluating && evalProgress && (
          <div
            role="status"
            aria-live="polite"
            className="mt-4 rounded-lg border border-indigo-200 bg-indigo-50/70 px-3.5 py-2 text-xs text-indigo-950"
          >
            Running sample {evalProgress.current} of {evalProgress.total} (
            <span className="font-mono">{evalProgress.sampleId}</span>)...
          </div>
        )}

        {evalError && (
          <div
            role="alert"
            className="mt-4 flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-900"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" aria-hidden="true" />
            <span>{evalError}</span>
          </div>
        )}

        {evalReport && (
          <div
            role="status"
            aria-live="polite"
            className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50/60 px-3.5 py-2 text-xs text-emerald-950"
          >
            <span>
              Evaluated on <strong>N={evalReport.sampleCount}</strong> labelled
              samples at{' '}
              <strong>
                {new Date(evalReport.evaluatedAt).toLocaleString()}
              </strong>
              .
            </span>
            <span className="text-[11px] text-emerald-800">
              Linkage evaluated via{' '}
              {evalReport.linkageMode === 'supabase_clusters'
                ? `Supabase match_grievances (>= ${CLUSTER_MATCH_THRESHOLD.toFixed(2)})`
                : `leave-one-out eval reference (>= ${CLUSTER_MATCH_THRESHOLD.toFixed(2)})`}
            </span>
          </div>
        )}

        {/* Targets vs Measured Results Table */}
        <div className="mt-4 overflow-x-auto rounded-lg border border-slate-200">
          <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
            <thead className="bg-slate-50 text-slate-500 uppercase">
              <tr>
                <th className="px-4 py-3 font-semibold">Metric</th>
                <th className="px-4 py-3 font-semibold">
                  PRD Pilot Target (Design Goal)
                </th>
                <th className="px-4 py-3 font-semibold">Measured Result</th>
                <th className="px-4 py-3 font-semibold">Evaluation Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white text-slate-700">
              <tr>
                <td className="px-4 py-3.5 font-semibold text-slate-900">
                  Department Classification (Precision / Recall / Macro F1)
                </td>
                <td className="px-4 py-3.5 font-mono text-[11px] text-slate-600">
                  Macro F1 &ge; 0.85
                </td>
                <td className="px-4 py-3.5 font-mono text-[11px]">
                  {evalReport ? (
                    <span className="font-semibold text-slate-900">
                      P: {formatPct(evalReport.departmentMetrics.precision)} / R:{' '}
                      {formatPct(evalReport.departmentMetrics.recall)} / F1:{' '}
                      {evalReport.departmentMetrics.f1.toFixed(2)}
                    </span>
                  ) : (
                    <span className="font-sans text-slate-500 italic">
                      Not yet evaluated
                    </span>
                  )}
                </td>
                <td className="px-4 py-3.5">
                  {evalReport ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 ring-1 ring-emerald-200">
                      <CheckCircle2 className="h-3 w-3" />
                      Evaluated (N={evalReport.sampleCount})
                    </span>
                  ) : (
                    <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-medium text-slate-600 ring-1 ring-slate-200">
                      Pending Benchmark Run
                    </span>
                  )}
                </td>
              </tr>

              <tr>
                <td className="px-4 py-3.5 font-semibold text-slate-900">
                  Category Classification (Precision / Recall / Macro F1)
                </td>
                <td className="px-4 py-3.5 font-mono text-[11px] text-slate-600">
                  Macro F1 &ge; 0.80
                </td>
                <td className="px-4 py-3.5 font-mono text-[11px]">
                  {evalReport ? (
                    <span className="font-semibold text-slate-900">
                      P: {formatPct(evalReport.categoryMetrics.precision)} / R:{' '}
                      {formatPct(evalReport.categoryMetrics.recall)} / F1:{' '}
                      {evalReport.categoryMetrics.f1.toFixed(2)}
                    </span>
                  ) : (
                    <span className="font-sans text-slate-500 italic">
                      Not yet evaluated
                    </span>
                  )}
                </td>
                <td className="px-4 py-3.5">
                  {evalReport ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 ring-1 ring-emerald-200">
                      <CheckCircle2 className="h-3 w-3" />
                      Evaluated (N={evalReport.sampleCount})
                    </span>
                  ) : (
                    <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-medium text-slate-600 ring-1 ring-slate-200">
                      Pending Benchmark Run
                    </span>
                  )}
                </td>
              </tr>

              <tr>
                <td className="px-4 py-3.5 font-semibold text-slate-900">
                  Semantic Duplicate / Cluster Linkage (at threshold{' '}
                  {CLUSTER_MATCH_THRESHOLD.toFixed(2)})
                </td>
                <td className="px-4 py-3.5 font-mono text-[11px] text-slate-600">
                  Precision &ge; 90.0%
                </td>
                <td className="px-4 py-3.5 font-mono text-[11px]">
                  {evalReport ? (
                    <span className="font-semibold text-slate-900">
                      P: {formatPct(evalReport.linkageMetrics.precision)} / R:{' '}
                      {formatPct(evalReport.linkageMetrics.recall)} / F1:{' '}
                      {evalReport.linkageMetrics.f1.toFixed(2)}
                    </span>
                  ) : (
                    <span className="font-sans text-slate-500 italic">
                      Not yet evaluated
                    </span>
                  )}
                </td>
                <td className="px-4 py-3.5">
                  {evalReport ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 ring-1 ring-emerald-200">
                      <CheckCircle2 className="h-3 w-3" />
                      Evaluated (N={evalReport.sampleCount})
                    </span>
                  ) : (
                    <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-medium text-slate-600 ring-1 ring-slate-200">
                      Pending Benchmark Run
                    </span>
                  )}
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* Expandable Sample-by-Sample Prediction Audit Table */}
        {evalReport && (
          <div className="mt-4 rounded-lg border border-slate-200">
            <button
              type="button"
              aria-expanded={showSampleBreakdown}
              onClick={() => setShowSampleBreakdown((prev) => !prev)}
              className="flex w-full items-center justify-between bg-slate-50 px-4 py-2.5 text-left text-xs font-semibold text-slate-800 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
            >
              <span>
                Sample-by-Sample Prediction Audit Table (
                {evalReport.samples.filter((s) => s.allPass).length}/
                {evalReport.sampleCount} full pass)
              </span>
              {showSampleBreakdown ? (
                <ChevronUp className="h-4 w-4 text-slate-500" />
              ) : (
                <ChevronDown className="h-4 w-4 text-slate-500" />
              )}
            </button>

            {showSampleBreakdown && (
              <div className="overflow-x-auto border-t border-slate-200">
                <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                  <thead className="bg-slate-50 text-[11px] text-slate-500 uppercase">
                    <tr>
                      <th className="px-4 py-2.5 font-semibold">Sample</th>
                      <th className="px-4 py-2.5 font-semibold">
                        Department (Expected vs. Predicted)
                      </th>
                      <th className="px-4 py-2.5 font-semibold">
                        Category (Expected vs. Predicted)
                      </th>
                      <th className="px-4 py-2.5 font-semibold">
                        Cluster Linkage
                      </th>
                      <th className="px-4 py-2.5 font-semibold">Result</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white text-slate-700">
                    {evalReport.samples.map((row) => (
                      <tr key={row.sample.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3 align-top">
                          <div className="font-mono font-semibold text-slate-900">
                            {row.sample.id}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {row.sample.language}
                          </div>
                        </td>

                        <td className="px-4 py-3 align-top">
                          <div className="text-[11px] text-slate-500">
                            Exp: {row.sample.expected_department}
                          </div>
                          <div
                            className={`mt-0.5 font-medium ${
                              row.departmentPass
                                ? 'text-emerald-700'
                                : 'text-rose-700'
                            }`}
                          >
                            Pred: {row.predictedDepartment}
                          </div>
                          {row.rawPredictedDepartment !==
                            row.predictedDepartment && (
                            <div className="text-[10px] text-slate-400">
                              Raw: {row.rawPredictedDepartment}
                            </div>
                          )}
                        </td>

                        <td className="px-4 py-3 align-top">
                          <div className="text-[11px] text-slate-500">
                            Exp: {row.sample.expected_category}
                          </div>
                          <div
                            className={`mt-0.5 font-medium ${
                              row.categoryPass
                                ? 'text-emerald-700'
                                : 'text-rose-700'
                            }`}
                          >
                            Pred: {row.predictedCategory}
                          </div>
                        </td>

                        <td className="px-4 py-3 align-top">
                          <div className="text-[11px] text-slate-500">
                            Exp:{' '}
                            {row.expectedLinked ? 'Linked' : 'Unassigned'}
                          </div>
                          <div
                            className={`mt-0.5 font-medium ${
                              row.linkagePass
                                ? 'text-emerald-700'
                                : 'text-rose-700'
                            }`}
                          >
                            Pred:{' '}
                            {row.predictedLinked ? 'Linked' : 'Unassigned'}
                            {row.topSimilarity !== null
                              ? ` (${(row.topSimilarity * 100).toFixed(1)}%)`
                              : ''}
                          </div>
                        </td>

                        <td className="px-4 py-3 align-top">
                          {row.allPass ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 ring-1 ring-emerald-200">
                              <CheckCircle2 className="h-3 w-3" />
                              Pass
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2.5 py-0.5 text-[11px] font-semibold text-rose-700 ring-1 ring-rose-200">
                              <XCircle className="h-3 w-3" />
                              Miss
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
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
                PostgreSQL append-only trigger + RLS + atomic RPC transactions
                (newest first).
              </p>
            </div>
          </div>

          <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700">
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
            {sortedAuditLogs.length} record
            {sortedAuditLogs.length === 1 ? '' : 's'}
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
                        <p className="leading-relaxed">
                          {formatAuditDetails(log.details)}
                        </p>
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
