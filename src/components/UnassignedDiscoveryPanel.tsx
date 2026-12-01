import { useCallback, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Compass,
  Edit3,
  FileSearch,
  FlaskConical,
  Info,
  Languages,
  Loader2,
  PlusCircle,
  ShieldAlert,
  Sparkles,
  XCircle,
} from 'lucide-react';
import {
  discoverUnassignedCandidateGroups,
  DISCOVERY_SIMILARITY_THRESHOLD,
  DISCOVERY_SUFFICIENCY_MIN_SIMILARITY,
  type DiscoveryAnalysisResult,
  type DiscoveryGroup,
} from '../lib/discovery';
import {
  generateRootCauseHypothesis,
  getEmbedding,
  type RootCauseHypothesis,
} from '../lib/gemini';
import { redactPII } from '../lib/privacy';
import {
  acceptDiscoveryHypothesisWithAudit,
  fetchUnassignedGrievanceEmbeddings,
  intakeGrievanceWithAudit,
  rejectDiscoveryHypothesisWithAudit,
} from '../services/grievanceService';
import type { Grievance } from '../types';

export interface UnassignedDiscoveryPanelProps {
  unassignedGrievances: Grievance[];
  refreshData: () => Promise<void>;
  onClusterCreated: (clusterId: string) => void;
}

interface CandidateHypothesisItem {
  group: DiscoveryGroup;
  hypothesis: RootCauseHypothesis;
}

interface EditDraft {
  title: string;
  rootCause: string;
  rootCauseHi: string;
  recommendedAction: string;
  rationale: string;
}

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;
const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

function computeObservedSpikePct(
  grievances: Grievance[],
  nowMs: number = Date.now()
): number {
  let last7 = 0;
  let prev23 = 0;

  for (const g of grievances) {
    const createdMs = Date.parse(g.created_at);
    if (Number.isNaN(createdMs)) continue;
    const ageMs = Math.max(0, nowMs - createdMs);
    if (ageMs <= SEVEN_DAYS_MS) {
      last7 += 1;
    } else if (ageMs <= THIRTY_DAYS_MS) {
      prev23 += 1;
    }
  }

  if (prev23 === 0) {
    return 0;
  }

  const recentDailyRate = last7 / 7;
  const baselineDailyRate = prev23 / 23;
  const pct = ((recentDailyRate - baselineDailyRate) / baselineDailyRate) * 100;
  return Math.max(0, Math.round(pct));
}

const DISTRICT_COORDS: Record<string, [number, number]> = {
  bhopal: [23.2599, 77.4126],
  indore: [22.7196, 75.8577],
  jabalpur: [23.1815, 79.9864],
  ujjain: [23.1765, 75.7885],
  gwalior: [26.2183, 78.1828],
};

const DEMO_UNASSIGNED_SAMPLES = [
  {
    district: 'Gwalior',
    block_ward: 'Thatipur Road Ward 24',
    department: 'Public Works (PWD)',
    category: 'Road & Culvert Damage',
    language: 'Hindi',
    rawText:
      'नाम: संजय श्रीवास्तव, मोबाइल: 9826511220। ग्वालियर थाटीपुर मुख्य मार्ग पर पुलिया के पास सड़क पूरी तरह धंस गई है और गहरे गड्ढों में पानी भरने से रोज़ दोपहिया वाहन फिसल रहे हैं।',
  },
  {
    district: 'Gwalior',
    block_ward: 'Thatipur Road Ward 24',
    department: 'Public Works (PWD)',
    category: 'Road & Culvert Damage',
    language: 'Hinglish',
    rawText:
      'Name: Pooja Tomar, Mob: +91 94251 88990. Thatipur Main Road Gwalior mein culvert slab tootne se 3 feet gehre gaddhe ho gaye hain. Ambulance aur school bus nikalne mein bahut khatra hai.',
  },
  {
    district: 'Gwalior',
    block_ward: 'Thatipur Road Ward 24',
    department: 'Public Works (PWD)',
    category: 'Road & Culvert Damage',
    language: 'English',
    rawText:
      'Name: Vikram Bhadoria, ID: 5512 4401 8899. Broken storm culvert slab and deep potholes near Thatipur intersection in Gwalior caused two scooter accidents this week. Urgent PWD road repair needed.',
  },
] as const;

function resolveDistrictCoordinates(district: string): [number, number] {
  const key = district.trim().toLowerCase();
  return DISTRICT_COORDS[key] ?? [23.2599, 77.4126];
}

function resolveBlockWard(group: DiscoveryGroup): string {
  const counts = new Map<string, number>();
  for (const g of group.grievances) {
    const cleaned = g.block_ward
      .replace(/\s*\(Pending Review\)\s*/i, '')
      .trim();
    if (!cleaned) continue;
    counts.set(cleaned, (counts.get(cleaned) ?? 0) + 1);
  }
  let best = `${group.dominantDistrict} — Emerging Cluster`;
  let maxCount = 0;
  for (const [ward, count] of counts.entries()) {
    if (count > maxCount) {
      best = ward;
      maxCount = count;
    }
  }
  return best;
}

function getConfidenceBadgeClass(level: RootCauseHypothesis['confidence_level']): string {
  if (level === 'High') {
    return 'bg-emerald-50 text-emerald-800 ring-emerald-200';
  }
  if (level === 'Medium') {
    return 'bg-amber-50 text-amber-800 ring-amber-200';
  }
  return 'bg-rose-50 text-rose-800 ring-rose-200';
}

export function UnassignedDiscoveryPanel({
  unassignedGrievances,
  refreshData,
  onClusterCreated,
}: UnassignedDiscoveryPanelProps) {
  const [discovering, setDiscovering] = useState(false);
  const [loadingSamples, setLoadingSamples] = useState(false);
  const [analysisResult, setAnalysisResult] =
    useState<DiscoveryAnalysisResult | null>(null);
  const [candidates, setCandidates] = useState<CandidateHypothesisItem[]>([]);
  const [expandedGroupIds, setExpandedGroupIds] = useState<Record<string, boolean>>({});
  const [cardLang, setCardLang] = useState<Record<string, 'en' | 'hi'>>({});
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<EditDraft | null>(null);
  const [rejectingGroupId, setRejectingGroupId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [busyGroupId, setBusyGroupId] = useState<string | null>(null);
  const [bannerMessage, setBannerMessage] = useState<{
    type: 'success' | 'error' | 'info';
    text: string;
  } | null>(null);

  const toggleExpanded = (groupId: string) => {
    setExpandedGroupIds((prev) => ({ ...prev, [groupId]: !prev[groupId] }));
  };

  const handleLoadDemoSamples = useCallback(async () => {
    setLoadingSamples(true);
    setBannerMessage(null);

    try {
      const createdCodes: string[] = [];
      const baseStamp = Date.now().toString().slice(-5);

      for (let i = 0; i < DEMO_UNASSIGNED_SAMPLES.length; i++) {
        const sample = DEMO_UNASSIGNED_SAMPLES[i];
        const { redactedText, redactedItems } = redactPII(sample.rawText);
        const embedding = await getEmbedding(redactedText);
        const ticketCode = `CM181-GWL-${baseStamp}-${i + 1}`;
        const createdAt = new Date(
          Date.now() - (2 - i) * 6 * 60 * 60 * 1000
        ).toISOString();

        await intakeGrievanceWithAudit({
          ticketCode,
          redactedText,
          language: sample.language,
          district: sample.district,
          blockWard: sample.block_ward,
          department: sample.department,
          category: sample.category,
          status: 'Open',
          reopenCount: i === 0 ? 1 : 0,
          daysToClose: null,
          clusterId: null,
          embedding,
          createdAt,
          similarity: null,
          threshold: 0.75,
          redactedCount: redactedItems.length,
          auditNote: 'Ingested via demo intake helper.',
        });

        createdCodes.push(ticketCode);
      }

      await refreshData();
      setBannerMessage({
        type: 'success',
        text: `Ingested 3 redacted unassigned grievances (${createdCodes.join(', ')}) via real PII redaction & /api/gemini embeddings. Click "Run Pattern Discovery" to analyze them.`,
      });
    } catch (err) {
      setBannerMessage({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Failed to ingest sample unassigned complaints.',
      });
    } finally {
      setLoadingSamples(false);
    }
  }, [refreshData]);

  const handleRunDiscovery = useCallback(async () => {
    setDiscovering(true);
    setBannerMessage(null);
    setEditingGroupId(null);
    setEditDraft(null);
    setRejectingGroupId(null);

    try {
      if (unassignedGrievances.length < 2) {
        const emptyResult: DiscoveryAnalysisResult = {
          sufficientGroups: [],
          insufficientGroups: unassignedGrievances.map((g) => ({
            groupId: g.ticket_code,
            grievances: [{ ...g, embedding: [] }],
            complaintCount: 1,
            meanPairwiseSimilarity: 0,
            dominantDistrict: g.district,
            districtDistribution: { [g.district]: 1 },
            dominantDepartment: g.department,
            dominantCategory: g.category,
            recurringKeywords: [],
            timeSpanHours: 0,
            sufficiencyStatus: 'Insufficient evidence',
            insufficiencyReason:
              'Only 1 isolated complaint found; at least 2 semantically related grievances are required before hypothesizing a systemic root cause.',
          })),
          missingEmbeddingTickets: [],
        };
        setAnalysisResult(emptyResult);
        setCandidates([]);
        return;
      }

      const embeddingMap = await fetchUnassignedGrievanceEmbeddings();

      const result = discoverUnassignedCandidateGroups(
        unassignedGrievances,
        embeddingMap
      );
      setAnalysisResult(result);

      if (result.sufficientGroups.length === 0) {
        setCandidates([]);
        return;
      }

      const generated: CandidateHypothesisItem[] = [];
      for (const group of result.sufficientGroups) {
        const cappedComplaints = group.grievances.slice(0, 20);
        const hypothesis = await generateRootCauseHypothesis({
          complaints: cappedComplaints.map((g) => ({
            ticket_id: g.ticket_code,
            district: g.district,
            department: g.department,
            category: g.category,
            redacted_text: g.redacted_text,
            created_at: g.created_at,
          })),
          patterns: {
            meanSimilarity: group.meanPairwiseSimilarity,
            recurringKeywords: group.recurringKeywords,
            dominantDistrict: group.dominantDistrict,
            dominantDepartment: group.dominantDepartment,
            dominantCategory: group.dominantCategory,
          },
        });
        generated.push({ group, hypothesis });
      }

      setCandidates(generated);
    } catch (err) {
      setBannerMessage({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Pattern discovery failed.',
      });
    } finally {
      setDiscovering(false);
    }
  }, [unassignedGrievances]);

  const persistAcceptedHypothesis = useCallback(
    async (
      item: CandidateHypothesisItem,
      mode: 'accepted' | 'modified',
      overrides?: EditDraft
    ) => {
      const { group, hypothesis } = item;
      setBusyGroupId(group.groupId);
      setBannerMessage(null);

      try {
        const finalTitle =
          overrides?.title.trim() || hypothesis.hypothesis_title_en;
        const finalRootCauseEn =
          overrides?.rootCause.trim() || hypothesis.root_cause_hypothesis_en;
        const finalRootCauseHi =
          overrides?.rootCauseHi.trim() || hypothesis.root_cause_hypothesis_hi;
        const finalRecommendedAction =
          overrides?.recommendedAction.trim() ||
          hypothesis.recommended_action_en;
        const [lat, lon] = resolveDistrictCoordinates(group.dominantDistrict);
        const reopenedCount = group.grievances.filter(
          (g) => g.reopen_count > 0 || g.status.toLowerCase() === 'reopened'
        ).length;
        const repeatRate =
          group.complaintCount > 0
            ? Math.round((reopenedCount / group.complaintCount) * 1000) / 10
            : 0;
        const riskScore = Math.min(
          95,
          Math.max(
            58,
            Math.round(
              hypothesis.confidence_score * 0.55 + group.complaintCount * 8
            )
          )
        );
        const spikePct = computeObservedSpikePct(group.grievances);
        const falseClosureFlag = group.grievances.some(
          (g) =>
            g.days_to_close !== null &&
            g.days_to_close <= 2 &&
            g.reopen_count > 0
        );

        const supportingIds = group.grievances.map((g) => g.id);

        const resolvedClusterId = await acceptDiscoveryHypothesisWithAudit({
          grievanceIds: supportingIds,
          district: group.dominantDistrict,
          blockWard: resolveBlockWard(group),
          department: group.dominantDepartment,
          title: finalTitle,
          rootCauseEn: finalRootCauseEn,
          rootCauseHi: finalRootCauseHi,
          recommendedAction: finalRecommendedAction,
          evidenceQuotes: group.grievances
            .slice(0, 3)
            .map((g) => `[${g.ticket_code}] ${g.redacted_text}`),
          riskScore,
          repeatRate,
          spikePct,
          falseClosureFlag,
          lat,
          lon,
          modified: mode === 'modified',
          meanSimilarity: group.meanPairwiseSimilarity,
          rationale: overrides?.rationale.trim() || null,
        });

        setCandidates((prev) =>
          prev.filter((c) => c.group.groupId !== group.groupId)
        );
        setEditingGroupId(null);
        setEditDraft(null);
        await refreshData();
        onClusterCreated(resolvedClusterId);
        setBannerMessage({
          type: 'success',
          text: `Verified cluster "${finalTitle}" created and linked atomically to ${supportingIds.length} grievance(s).`,
        });
      } catch (err) {
        setBannerMessage({
          type: 'error',
          text:
            err instanceof Error
              ? err.message
              : 'Failed saving discovered cluster.',
        });
      } finally {
        setBusyGroupId(null);
      }
    },
    [onClusterCreated, refreshData]
  );

  const handleRejectHypothesis = useCallback(
    async (item: CandidateHypothesisItem) => {
      const { group, hypothesis } = item;
      setBusyGroupId(group.groupId);
      setBannerMessage(null);

      try {
        await rejectDiscoveryHypothesisWithAudit({
          grievanceIds: group.grievances.map((g) => g.id),
          hypothesisTitle: hypothesis.hypothesis_title_en,
          rationale: rejectReason.trim() || null,
        });

        setCandidates((prev) =>
          prev.filter((c) => c.group.groupId !== group.groupId)
        );
        setRejectingGroupId(null);
        setRejectReason('');
        await refreshData();
        setBannerMessage({
          type: 'info',
          text: `Rejected hypothesis "${hypothesis.hypothesis_title_en}". Supporting grievances remain unassigned and the rejection was logged atomically.`,
        });
      } catch (err) {
        setBannerMessage({
          type: 'error',
          text:
            err instanceof Error
              ? err.message
              : 'Failed logging hypothesis rejection.',
        });
      } finally {
        setBusyGroupId(null);
      }
    },
    [refreshData, rejectReason]
  );

  const showInsufficientState =
    analysisResult !== null && candidates.length === 0 && !discovering;

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
      {/* Header Row */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Compass className="h-4 w-4 text-indigo-600" />
            <h2 className="text-base font-semibold text-slate-900">
              Unassigned Grievance Discovery
            </h2>
            <span className="rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-800 ring-1 ring-amber-200">
              {unassignedGrievances.length} unassigned (cluster_id = null)
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-600">
            Groups unassigned grievances via pairwise cosine similarity (&ge;{' '}
            {Math.round(DISCOVERY_SIMILARITY_THRESHOLD * 100)}%, min 2
            complaints, &ge;{' '}
            {Math.round(DISCOVERY_SUFFICIENCY_MIN_SIMILARITY * 100)}% coherence)
            and generates an unverified AI hypothesis for officer review.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={loadingSamples || discovering}
            onClick={() => void handleLoadDemoSamples()}
            title="Demo intake helper: runs real client-side PII redaction, /api/gemini embedding, and Supabase insert with cluster_id = null"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {loadingSamples ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-600" />
            ) : (
              <PlusCircle className="h-3.5 w-3.5 text-indigo-600" />
            )}
            <span>
              {loadingSamples
                ? 'Ingesting 3 Samples...'
                : 'Load 3 Related Unassigned Sample Complaints'}
            </span>
          </button>

          <button
            type="button"
            disabled={discovering || loadingSamples}
            onClick={() => void handleRunDiscovery()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-2xs transition-colors hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {discovering ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <FlaskConical className="h-3.5 w-3.5" />
            )}
            <span>
              {discovering ? 'Running Discovery...' : 'Run Pattern Discovery'}
            </span>
          </button>
        </div>
      </div>

      <p className="mt-2 text-[11px] text-slate-500">
        Demo intake helper note: &ldquo;Load 3 Related Unassigned Sample
        Complaints&rdquo; executes the real client-side PII redaction &rarr;{' '}
        <code className="rounded bg-slate-100 px-1">/api/gemini</code>{' '}
        embedding &rarr; Supabase insert pipeline (Gwalior PWD culvert/pothole
        complaints) so multi-complaint discovery can be tested in one click.
      </p>

      {bannerMessage && (
        <div
          role={bannerMessage.type === 'error' ? 'alert' : 'status'}
          aria-live="polite"
          className={`mt-4 flex items-start gap-2 rounded-lg border px-3.5 py-2.5 text-xs font-medium ${
            bannerMessage.type === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : bannerMessage.type === 'error'
                ? 'border-rose-200 bg-rose-50 text-rose-900'
                : 'border-sky-200 bg-sky-50 text-sky-900'
          }`}
        >
          {bannerMessage.type === 'success' ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
          ) : bannerMessage.type === 'error' ? (
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
          ) : (
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-sky-600" />
          )}
          <span>{bannerMessage.text}</span>
        </div>
      )}

      {/* Insufficient Evidence State */}
      {showInsufficientState && (
        <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50/70 p-4">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <div className="flex-1 space-y-2">
              <div className="text-sm font-semibold text-amber-950">
                Insufficient evidence — No root-cause hypothesis generated
              </div>
              <p className="text-xs text-amber-900">
                {unassignedGrievances.length < 2
                  ? `Only ${unassignedGrievances.length} unassigned grievance found. At least 2 semantically related unassigned grievances (mean cosine similarity >= ${Math.round(
                      DISCOVERY_SUFFICIENCY_MIN_SIMILARITY * 100
                    )}%) are required before hypothesizing a systemic root cause.`
                  : 'No unassigned grievance group met the sufficiency gate (>= 2 related complaints with >= 70% mean cosine similarity). Nothing was fabricated.'}
              </p>

              {analysisResult.insufficientGroups.length > 0 && (
                <div className="space-y-2 pt-1">
                  {analysisResult.insufficientGroups.map((grp) => (
                    <div
                      key={grp.groupId}
                      className="rounded-lg border border-amber-200/80 bg-white p-3 text-xs"
                    >
                      <div className="font-semibold text-slate-900">
                        {grp.insufficiencyReason}
                      </div>
                      <div className="mt-2 space-y-1.5">
                        {grp.grievances.map((g) => (
                          <div
                            key={g.id}
                            className="rounded bg-slate-50 px-2.5 py-1.5 text-[11px] text-slate-700"
                          >
                            <span className="font-mono font-semibold text-slate-900">
                              {g.ticket_code}
                            </span>{' '}
                            ({g.district} • {g.department}): {g.redacted_text}
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {analysisResult.missingEmbeddingTickets.length > 0 && (
                <div className="rounded-lg border border-amber-200 bg-white p-3 text-xs text-slate-700">
                  <span className="font-semibold">
                    Missing 768-dim embeddings:
                  </span>{' '}
                  {analysisResult.missingEmbeddingTickets
                    .map((g) => g.ticket_code)
                    .join(', ')}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Candidate Hypothesis Cards */}
      {candidates.length > 0 && (
        <div className="mt-5 space-y-5">
          {candidates.map((item) => {
            const { group, hypothesis } = item;
            const activeLang = cardLang[group.groupId] ?? 'en';
            const isExpanded = Boolean(expandedGroupIds[group.groupId]);
            const isEditing = editingGroupId === group.groupId;
            const isRejecting = rejectingGroupId === group.groupId;
            const isBusy = busyGroupId === group.groupId;

            return (
              <div
                key={group.groupId}
                className="rounded-xl border-2 border-indigo-200 bg-slate-50/50 p-5"
              >
                {/* Unverified AI Banner + Bilingual Toggle */}
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-3 py-1 text-[11px] font-bold tracking-wide text-amber-900 ring-1 ring-amber-300">
                      <AlertTriangle className="h-3.5 w-3.5 text-amber-700" />
                      UNVERIFIED AI HYPOTHESIS — REQUIRES OFFICER REVIEW
                    </span>

                    <span
                      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ${getConfidenceBadgeClass(
                        hypothesis.confidence_level
                      )}`}
                    >
                      Confidence: {hypothesis.confidence_level} (
                      {hypothesis.confidence_score}/100)
                    </span>
                  </div>

                  <div
                    role="group"
                    aria-label="Hypothesis language selector"
                    className="inline-flex shrink-0 items-center gap-1 self-start rounded-lg border border-slate-200 bg-white p-1"
                  >
                    <Languages className="ml-1.5 h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                    <button
                      type="button"
                      aria-pressed={activeLang === 'en'}
                      onClick={() =>
                        setCardLang((prev) => ({
                          ...prev,
                          [group.groupId]: 'en',
                        }))
                      }
                      className={`rounded-md px-2 py-0.5 text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
                        activeLang === 'en'
                          ? 'bg-slate-900 text-white'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      English
                    </button>
                    <button
                      type="button"
                      aria-pressed={activeLang === 'hi'}
                      onClick={() =>
                        setCardLang((prev) => ({
                          ...prev,
                          [group.groupId]: 'hi',
                        }))
                      }
                      className={`rounded-md px-2 py-0.5 text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
                        activeLang === 'hi'
                          ? 'bg-slate-900 text-white'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      हिंदी
                    </button>
                  </div>
                </div>

                {/* Hypothesis Title & Body */}
                <div className="mt-4 space-y-3">
                  <h3 className="text-lg font-semibold text-slate-900">
                    {activeLang === 'en'
                      ? hypothesis.hypothesis_title_en
                      : hypothesis.hypothesis_title_hi}
                  </h3>

                  {/* Recurring Patterns Strip */}
                  <div className="flex flex-wrap items-center gap-2 text-[11px]">
                    <span className="rounded-md bg-white px-2.5 py-1 font-semibold text-slate-800 ring-1 ring-slate-200">
                      {group.complaintCount} Supporting Tickets
                    </span>
                    <span className="rounded-md bg-indigo-50 px-2.5 py-1 font-semibold text-indigo-800 ring-1 ring-indigo-200">
                      Mean Similarity:{' '}
                      {(group.meanPairwiseSimilarity * 100).toFixed(1)}%
                    </span>
                    <span className="rounded-md bg-white px-2.5 py-1 font-medium text-slate-700 ring-1 ring-slate-200">
                      District: {group.dominantDistrict}
                    </span>
                    <span className="rounded-md bg-white px-2.5 py-1 font-medium text-slate-700 ring-1 ring-slate-200">
                      Dept: {group.dominantDepartment}
                    </span>
                    <span className="rounded-md bg-white px-2.5 py-1 font-medium text-slate-700 ring-1 ring-slate-200">
                      Category: {group.dominantCategory}
                    </span>
                    <span className="rounded-md bg-white px-2.5 py-1 font-medium text-slate-700 ring-1 ring-slate-200">
                      Span: {group.timeSpanHours}h
                    </span>
                    {group.recurringKeywords.map((kw) => (
                      <span
                        key={kw}
                        className="rounded-full bg-sky-50 px-2.5 py-0.5 font-medium text-sky-800 ring-1 ring-sky-200"
                      >
                        #{kw}
                      </span>
                    ))}
                  </div>

                  {/* Hypothesis Synthesis & Recommended Action */}
                  <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                    <div className="rounded-lg border border-slate-200 bg-white p-4">
                      <div className="flex items-center gap-1.5 text-[11px] font-semibold tracking-wide text-indigo-700 uppercase">
                        <Sparkles className="h-3.5 w-3.5" />
                        <span>Root-Cause Hypothesis</span>
                      </div>
                      <p className="mt-1.5 text-xs leading-relaxed text-slate-800">
                        {activeLang === 'en'
                          ? hypothesis.root_cause_hypothesis_en
                          : hypothesis.root_cause_hypothesis_hi}
                      </p>
                    </div>

                    <div className="rounded-lg border border-emerald-200 bg-emerald-50/40 p-4">
                      <div className="text-[11px] font-semibold tracking-wide text-emerald-800 uppercase">
                        Suggested Verification / Preventive Action
                      </div>
                      <p className="mt-1.5 text-xs leading-relaxed text-slate-800">
                        {activeLang === 'en'
                          ? hypothesis.recommended_action_en
                          : hypothesis.recommended_action_hi}
                      </p>
                    </div>
                  </div>

                  {/* Uncertainty & Evidence Limitations Callout */}
                  <div className="rounded-lg border border-amber-200 bg-amber-50/80 p-3.5 text-xs text-amber-950">
                    <div className="font-semibold">
                      Uncertainty & Evidence Limitations
                    </div>
                    <p className="mt-1 leading-relaxed">
                      {hypothesis.uncertainty_notes}
                    </p>
                    <p className="mt-1.5 text-[11px] text-amber-900">
                      Cited Tickets:{' '}
                      <span className="font-mono font-semibold">
                        {hypothesis.evidence_citations.join(', ')}
                      </span>
                    </p>
                  </div>

                  {/* Expandable Supporting Grievances */}
                  <div className="rounded-lg border border-slate-200 bg-white">
                    <button
                      type="button"
                      aria-expanded={isExpanded}
                      onClick={() => toggleExpanded(group.groupId)}
                      className="flex w-full items-center justify-between px-4 py-2.5 text-left text-xs font-semibold text-slate-800 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                    >
                      <span className="inline-flex items-center gap-1.5">
                        <FileSearch className="h-3.5 w-3.5 text-indigo-600" />
                        Supporting Grievances ({group.complaintCount})
                      </span>
                      {isExpanded ? (
                        <ChevronUp className="h-4 w-4 text-slate-500" />
                      ) : (
                        <ChevronDown className="h-4 w-4 text-slate-500" />
                      )}
                    </button>

                    {isExpanded && (
                      <div className="divide-y divide-slate-100 border-t border-slate-200">
                        {group.grievances.map((g) => (
                          <div key={g.id} className="px-4 py-3 text-xs">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-mono font-semibold text-slate-900">
                                {g.ticket_code}
                              </span>
                              <span className="font-mono text-[11px] text-slate-500">
                                {new Date(g.created_at).toLocaleString()}
                              </span>
                            </div>
                            <p className="mt-1 leading-relaxed text-slate-700">
                              {g.redacted_text}
                            </p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Inline Modify & Accept Form */}
                  {isEditing && editDraft && (
                    <div className="space-y-3 rounded-lg border border-amber-300 bg-white p-4">
                      <div className="text-xs font-semibold text-slate-900">
                        Modify Hypothesis Before Verification
                      </div>
                      <div>
                        <label
                          htmlFor={`modify-title-${group.groupId}`}
                          className="block text-[11px] font-medium text-slate-700"
                        >
                          Cluster Title
                        </label>
                        <input
                          id={`modify-title-${group.groupId}`}
                          type="text"
                          value={editDraft.title}
                          onChange={(e) =>
                            setEditDraft({ ...editDraft, title: e.target.value })
                          }
                          className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor={`modify-rc-en-${group.groupId}`}
                          className="block text-[11px] font-medium text-slate-700"
                        >
                          Root-Cause Explanation (English)
                        </label>
                        <textarea
                          id={`modify-rc-en-${group.groupId}`}
                          rows={2}
                          value={editDraft.rootCause}
                          onChange={(e) =>
                            setEditDraft({
                              ...editDraft,
                              rootCause: e.target.value,
                            })
                          }
                          className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor={`modify-rc-hi-${group.groupId}`}
                          className="block text-[11px] font-medium text-slate-700"
                        >
                          Root-Cause Explanation (हिंदी)
                        </label>
                        <textarea
                          id={`modify-rc-hi-${group.groupId}`}
                          rows={2}
                          value={editDraft.rootCauseHi}
                          onChange={(e) =>
                            setEditDraft({
                              ...editDraft,
                              rootCauseHi: e.target.value,
                            })
                          }
                          className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor={`modify-action-${group.groupId}`}
                          className="block text-[11px] font-medium text-slate-700"
                        >
                          Recommended Preventive Action
                        </label>
                        <textarea
                          id={`modify-action-${group.groupId}`}
                          rows={2}
                          value={editDraft.recommendedAction}
                          onChange={(e) =>
                            setEditDraft({
                              ...editDraft,
                              recommendedAction: e.target.value,
                            })
                          }
                          className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor={`modify-rationale-${group.groupId}`}
                          className="block text-[11px] font-medium text-slate-700"
                        >
                          Officer Modification Rationale (optional)
                        </label>
                        <input
                          id={`modify-rationale-${group.groupId}`}
                          type="text"
                          value={editDraft.rationale}
                          onChange={(e) =>
                            setEditDraft({
                              ...editDraft,
                              rationale: e.target.value,
                            })
                          }
                          placeholder="e.g., Confirmed ward location and PWD division"
                          className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
                        />
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() =>
                            void persistAcceptedHypothesis(
                              item,
                              'modified',
                              editDraft
                            )
                          }
                          className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-60"
                        >
                          <Check className="h-3.5 w-3.5" />
                          <span>Save Modified Cluster & Link Tickets</span>
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => {
                            setEditingGroupId(null);
                            setEditDraft(null);
                          }}
                          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Inline Reject Confirmation */}
                  {isRejecting && (
                    <div className="space-y-2.5 rounded-lg border border-rose-200 bg-white p-4">
                      <label
                        htmlFor={`reject-reason-${group.groupId}`}
                        className="block text-xs font-semibold text-rose-900"
                      >
                        Rejection Reason (logged to audit_logs; grievances remain
                        unassigned)
                      </label>
                      <input
                        id={`reject-reason-${group.groupId}`}
                        type="text"
                        value={rejectReason}
                        onChange={(e) => setRejectReason(e.target.value)}
                        placeholder="e.g., Separate unrelated street segments; requires field check"
                        className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs text-slate-900 focus:border-rose-500 focus:outline-none"
                      />
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleRejectHypothesis(item)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-60"
                        >
                          <XCircle className="h-3.5 w-3.5" />
                          <span>Confirm Rejection</span>
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => {
                            setRejectingGroupId(null);
                            setRejectReason('');
                          }}
                          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Officer / Analyst Action Buttons */}
                  {!isEditing && !isRejecting && (
                    <div className="flex flex-wrap items-center gap-2.5 pt-1">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          void persistAcceptedHypothesis(item, 'accepted')
                        }
                        className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white shadow-2xs hover:bg-emerald-700 disabled:opacity-60"
                      >
                        {isBusy ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Check className="h-3.5 w-3.5" />
                        )}
                        <span>Accept Hypothesis</span>
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => {
                          setEditingGroupId(group.groupId);
                          setEditDraft({
                            title: hypothesis.hypothesis_title_en,
                            rootCause: hypothesis.root_cause_hypothesis_en,
                            rootCauseHi: hypothesis.root_cause_hypothesis_hi,
                            recommendedAction: hypothesis.recommended_action_en,
                            rationale: '',
                          });
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3.5 py-2 text-xs font-semibold text-white shadow-2xs hover:bg-amber-700 disabled:opacity-60"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                        <span>Modify &amp; Accept</span>
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => setRejectingGroupId(group.groupId)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3.5 py-2 text-xs font-semibold text-white shadow-2xs hover:bg-rose-700 disabled:opacity-60"
                      >
                        <XCircle className="h-3.5 w-3.5" />
                        <span>Reject Hypothesis</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

export default UnassignedDiscoveryPanel;
