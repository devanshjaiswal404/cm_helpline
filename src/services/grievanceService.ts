import { parseEmbeddingVector } from '../lib/discovery';
import { CLUSTER_MATCH_THRESHOLD, type SemanticMatchCandidate } from '../lib/matching';
import { supabase } from '../lib/supabase';

export interface ReviewClusterParams {
  clusterId: string;
  reviewStatus: 'accepted' | 'modified' | 'rejected';
  rationale?: string | null;
}

export interface SaveInterventionParams {
  interventionId: string | null;
  clusterId: string;
  title: string;
  description: string;
  department: string;
  status: 'PLANNED' | 'IN_PROGRESS' | 'COMPLETED';
  rationale?: string | null;
  startedAt: string | null;
  completedAt: string | null;
}

export interface AcceptDiscoveryHypothesisParams {
  grievanceIds: string[];
  district: string;
  blockWard: string;
  department: string;
  title: string;
  rootCauseEn: string;
  rootCauseHi: string;
  recommendedAction: string;
  evidenceQuotes: string[];
  riskScore: number;
  repeatRate: number;
  spikePct: number;
  falseClosureFlag: boolean;
  lat: number;
  lon: number;
  modified: boolean;
  meanSimilarity: number;
  rationale?: string | null;
}

export interface RejectDiscoveryHypothesisParams {
  grievanceIds: string[];
  hypothesisTitle: string;
  rationale?: string | null;
}

export interface IntakeGrievanceParams {
  ticketCode: string;
  redactedText: string;
  language: string;
  district: string;
  blockWard: string;
  department: string;
  category: string;
  status?: string;
  reopenCount?: number;
  daysToClose?: number | null;
  clusterId: string | null;
  embedding: number[];
  createdAt?: string | null;
  similarity: number | null;
  threshold: number;
  redactedCount: number;
  auditNote?: string | null;
}

function formatSupabaseError(
  context: string,
  error: { message: string; details?: string | null }
): Error {
  const detailSuffix = error.details ? ` (${error.details})` : '';
  return new Error(`${context}: ${error.message}${detailSuffix}`);
}

async function invokeRpc<T>(
  fnName: string,
  params: Record<string, unknown>,
  contextLabel: string
): Promise<T> {
  const { data, error } = await supabase.rpc(fnName, params);
  if (error) {
    throw formatSupabaseError(contextLabel, error);
  }
  return data as T;
}

/**
 * Atomically updates a cluster's officer review status and records an immutable audit event.
 */
export async function reviewClusterWithAudit(
  params: ReviewClusterParams
): Promise<string> {
  return invokeRpc<string>(
    'review_cluster_with_audit',
    {
      p_cluster_id: params.clusterId,
      p_review_status: params.reviewStatus,
      p_rationale: params.rationale ?? null,
    },
    'Cluster review RPC failed'
  );
}

/**
 * Atomically creates or updates a departmental preventive intervention and records an audit event.
 */
export async function saveInterventionWithAudit(
  params: SaveInterventionParams
): Promise<string> {
  return invokeRpc<string>(
    'save_intervention_with_audit',
    {
      p_intervention_id: params.interventionId,
      p_cluster_id: params.clusterId,
      p_title: params.title,
      p_description: params.description,
      p_department: params.department,
      p_status: params.status,
      p_rationale: params.rationale ?? null,
      p_started_at: params.startedAt,
      p_completed_at: params.completedAt,
    },
    'Intervention RPC failed'
  );
}

/**
 * Atomically creates a verified cluster from an AI root-cause hypothesis, links its supporting
 * unassigned grievances, and records an immutable audit event.
 */
export async function acceptDiscoveryHypothesisWithAudit(
  params: AcceptDiscoveryHypothesisParams
): Promise<string> {
  const clusterId = await invokeRpc<string | null>(
    'accept_discovery_hypothesis_with_audit',
    {
      p_grievance_ids: params.grievanceIds,
      p_district: params.district,
      p_block_ward: params.blockWard,
      p_department: params.department,
      p_title: params.title,
      p_root_cause_en: params.rootCauseEn,
      p_root_cause_hi: params.rootCauseHi,
      p_recommended_action: params.recommendedAction,
      p_evidence_quotes: params.evidenceQuotes,
      p_risk_score: params.riskScore,
      p_repeat_rate: params.repeatRate,
      p_spike_pct: params.spikePct,
      p_false_closure_flag: params.falseClosureFlag,
      p_lat: params.lat,
      p_lon: params.lon,
      p_modified: params.modified,
      p_mean_similarity: params.meanSimilarity,
      p_rationale: params.rationale ?? null,
    },
    'Failed saving discovered cluster'
  );

  if (!clusterId) {
    throw new Error('Failed saving discovered cluster: No cluster ID returned.');
  }

  return clusterId;
}

/**
 * Records an immutable rejection audit log for an AI discovery hypothesis while keeping
 * supporting grievances unassigned.
 */
export async function rejectDiscoveryHypothesisWithAudit(
  params: RejectDiscoveryHypothesisParams
): Promise<string> {
  return invokeRpc<string>(
    'reject_discovery_hypothesis_with_audit',
    {
      p_grievance_ids: params.grievanceIds,
      p_hypothesis_title: params.hypothesisTitle,
      p_rationale: params.rationale ?? null,
    },
    'Reject hypothesis RPC failed'
  );
}

/**
 * Atomically persists a PII-redacted grievance with its 768-dim embedding and audit provenance.
 */
export async function intakeGrievanceWithAudit(
  params: IntakeGrievanceParams
): Promise<string> {
  return invokeRpc<string>(
    'intake_grievance_with_audit',
    {
      p_ticket_code: params.ticketCode,
      p_redacted_text: params.redactedText,
      p_language: params.language,
      p_district: params.district,
      p_block_ward: params.blockWard,
      p_department: params.department,
      p_category: params.category,
      p_status: params.status ?? 'Open',
      p_reopen_count: params.reopenCount ?? 0,
      p_days_to_close: params.daysToClose ?? null,
      p_cluster_id: params.clusterId,
      p_embedding: params.embedding,
      p_created_at: params.createdAt ?? null,
      p_similarity: params.similarity,
      p_threshold: params.threshold,
      p_redacted_count: params.redactedCount,
      p_audit_note: params.auditNote ?? null,
    },
    'Atomic intake RPC failed'
  );
}

/**
 * Queries pgvector semantic nearest neighbors for a grievance embedding via `match_grievances`.
 */
export async function matchGrievancesByEmbedding(
  embedding: number[],
  matchThreshold: number = CLUSTER_MATCH_THRESHOLD,
  matchCount = 5
): Promise<SemanticMatchCandidate[]> {
  const data = await invokeRpc<SemanticMatchCandidate[] | null>(
    'match_grievances',
    {
      query_embedding: embedding,
      match_threshold: matchThreshold,
      match_count: matchCount,
    },
    'match_grievances RPC failed'
  );

  return data ?? [];
}

/**
 * Fetches 768-dim pgvector embeddings strictly for unassigned (`cluster_id IS NULL`)
 * grievances needed by client-side discovery grouping.
 */
export async function fetchUnassignedGrievanceEmbeddings(): Promise<
  Map<string, number[]>
> {
  const { data, error } = await supabase
    .from('grievances')
    .select('id, embedding')
    .eq('is_demo', false)
    .is('cluster_id', null);

  if (error) {
    throw formatSupabaseError(
      'Failed loading unassigned grievance vectors',
      error
    );
  }

  const embeddingMap = new Map<string, number[]>();
  for (const row of data ?? []) {
    const parsed = parseEmbeddingVector(row.embedding);
    if (parsed) {
      embeddingMap.set(row.id as string, parsed);
    }
  }
  return embeddingMap;
}
