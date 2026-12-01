import type { Cluster } from '../types';
import {
  computeVectorNorm,
  cosineSimilarityWithNorms,
} from './discovery';

export { computeVectorNorm, cosineSimilarityWithNorms };

export const DEFAULT_CLUSTER_MATCH_THRESHOLD = 0.75;
export const MIN_CLUSTER_MATCH_THRESHOLD = 0.5;
export const MAX_CLUSTER_MATCH_THRESHOLD = 0.95;

function resolveClusterMatchThreshold(): number {
  const raw = Number(import.meta.env?.VITE_CLUSTER_MATCH_THRESHOLD);
  if (!Number.isFinite(raw) || raw <= 0) {
    return DEFAULT_CLUSTER_MATCH_THRESHOLD;
  }
  return Math.min(
    MAX_CLUSTER_MATCH_THRESHOLD,
    Math.max(MIN_CLUSTER_MATCH_THRESHOLD, raw)
  );
}

/**
 * Configurable cosine-similarity threshold (clamped to [0.50, 0.95]) required
 * before linking an incoming grievance to an existing root-cause cluster.
 */
export const CLUSTER_MATCH_THRESHOLD = resolveClusterMatchThreshold();

export interface SemanticMatchCandidate {
  id: string;
  ticket_code?: string;
  redacted_text: string;
  district?: string;
  block_ward?: string;
  department?: string;
  cluster_id: string | null;
  similarity: number;
}

export interface ClusterMatchDecision {
  matchedCluster: Cluster | null;
  matchedClusterId: string | null;
  qualifyingMatch: SemanticMatchCandidate | null;
  topMatch: SemanticMatchCandidate | null;
  topObservedSimilarity: number | null;
  threshold: number;
}

function normalizeToken(value: string | undefined): string {
  return (value ?? '').trim().toLowerCase();
}

function scoreJurisdictionRelevance(
  candidate: SemanticMatchCandidate,
  cluster: Cluster,
  targetDistrict: string,
  targetDepartment: string
): number {
  let score = 0;
  const normDistrict = normalizeToken(targetDistrict);
  const normDept = normalizeToken(targetDepartment);

  if (normDistrict && normalizeToken(cluster.district) === normDistrict) {
    score += 2;
  }
  if (
    normDept &&
    (normalizeToken(cluster.department).includes(normDept) ||
      normDept.includes(normalizeToken(cluster.department)) ||
      normalizeToken(candidate.department) === normDept)
  ) {
    score += 1;
  }
  return score;
}

/**
 * Evaluates pgvector candidates strictly against `threshold`.
 * Never falls back to district-only or clusters[0] defaults.
 */
export function selectQualifiedClusterMatch(
  matches: SemanticMatchCandidate[],
  clusters: Cluster[],
  targetDistrict: string,
  targetDepartment: string,
  threshold: number = CLUSTER_MATCH_THRESHOLD
): ClusterMatchDecision {
  const sortedBySimilarity = [...matches].sort(
    (a, b) => b.similarity - a.similarity
  );
  const topMatch = sortedBySimilarity[0] ?? null;
  const topObservedSimilarity =
    topMatch && Number.isFinite(topMatch.similarity)
      ? topMatch.similarity
      : null;

  const clusterById = new Map<string, Cluster>(
    clusters.map((cluster) => [cluster.id, cluster])
  );

  const qualifying = sortedBySimilarity
    .filter(
      (candidate) =>
        Number.isFinite(candidate.similarity) &&
        candidate.similarity >= threshold &&
        candidate.cluster_id !== null &&
        clusterById.has(candidate.cluster_id)
    )
    .map((candidate) => {
      const cluster = clusterById.get(candidate.cluster_id!)!;
      return {
        candidate,
        cluster,
        relevance: scoreJurisdictionRelevance(
          candidate,
          cluster,
          targetDistrict,
          targetDepartment
        ),
      };
    });

  if (qualifying.length === 0) {
    return {
      matchedCluster: null,
      matchedClusterId: null,
      qualifyingMatch: null,
      topMatch,
      topObservedSimilarity,
      threshold,
    };
  }

  qualifying.sort((a, b) => {
    const simDiff = b.candidate.similarity - a.candidate.similarity;
    if (Math.abs(simDiff) > 0.0001) {
      return simDiff;
    }
    return b.relevance - a.relevance;
  });

  const best = qualifying[0];

  return {
    matchedCluster: best.cluster,
    matchedClusterId: best.cluster.id,
    qualifyingMatch: best.candidate,
    topMatch,
    topObservedSimilarity,
    threshold,
  };
}

/**
 * Alias for `selectQualifiedClusterMatch` preserving backward compatibility
 * for callers expecting a strict thresholded best-match selector.
 */
export const selectBestClusterMatch = selectQualifiedClusterMatch;
