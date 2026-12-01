import type { Grievance } from '../types';

export const DISCOVERY_SIMILARITY_THRESHOLD = 0.72;
export const DISCOVERY_SUFFICIENCY_MIN_SIMILARITY = 0.7;
export const MIN_CLUSTER_SIZE = 2;

export interface GrievanceWithEmbedding extends Grievance {
  embedding: number[];
  norm?: number;
}

export interface DiscoveryGroup {
  groupId: string;
  grievances: GrievanceWithEmbedding[];
  complaintCount: number;
  meanPairwiseSimilarity: number;
  dominantDistrict: string;
  districtDistribution: Record<string, number>;
  dominantDepartment: string;
  dominantCategory: string;
  recurringKeywords: string[];
  timeSpanHours: number;
  sufficiencyStatus: 'Sufficient' | 'Insufficient evidence';
  insufficiencyReason: string | null;
}

export interface DiscoveryAnalysisResult {
  sufficientGroups: DiscoveryGroup[];
  insufficientGroups: DiscoveryGroup[];
  missingEmbeddingTickets: Grievance[];
}

const STOPWORDS = new Set([
  // English stopwords
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'have', 'has', 'had',
  'are', 'was', 'were', 'been', 'being', 'will', 'would', 'could', 'should',
  'not', 'but', 'all', 'any', 'can', 'into', 'our', 'out', 'over', 'per',
  'days', 'day', 'since', 'last', 'week', 'very', 'more', 'there', 'their',
  'they', 'them', 'then', 'than', 'also', 'only', 'even', 'after', 'before',
  'near', 'here', 'every', 'still', 'without', 'due', 'two', 'three', 'one',
  // Hinglish stopwords
  'hai', 'hain', 'nahi', 'nahin', 'mein', 'me', 'par', 'aur', 'se', 'ko',
  'ke', 'ka', 'ki', 'kya', 'ho', 'raha', 'rahi', 'rahe', 'gaya', 'gayi',
  'kar', 'diya', 'bhi', 'bahut', 'bilkul', 'pichle', 'din', 'dino', 'dinon',
  'roz', 'subah', 'sham', 'raat', 'abhi', 'tak', 'liye', 'wala', 'wali',
  'koi', 'sab', 'apna', 'hum', 'aap', 'yeh', 'woh', 'jab', 'tab', 'phir',
  'baad', 'paas', 'pe', 'toh', 'hua', 'hue', 'hui', 'ja', 'aa', 'rha', 'rhi',
  // Devanagari Hindi stopwords
  'है', 'हैं', 'नहीं', 'में', 'पर', 'और', 'से', 'को', 'के', 'का', 'की',
  'हो', 'रहा', 'रही', 'रहे', 'गया', 'गई', 'कर', 'दिया', 'भी', 'बहुत',
  'बिल्कुल', 'पिछले', 'दिन', 'दिनों', 'तक', 'लिए', 'वाला', 'वाली', 'कोई',
  'यह', 'वह', 'जब', 'तब', 'फिर', 'बाद', 'पास', 'हुआ', 'हुए', 'हुई',
  'आ', 'जा', 'थे', 'था', 'थी', 'एक', 'दो', 'तीन', 'सब', 'अपना', 'हम',
  // Redaction & helpline boilerplate tokens
  'redacted', 'name', 'phone', 'email', 'id', 'mob', 'mobile', 'contact',
  'complaint', 'ticket', 'helpline', 'नाम', 'मोबाइल', 'फोन', 'शिकायत',
]);

/**
 * Parses a pgvector column value returned by PostgREST (number[] or "[0.1,...]" string).
 */
export function parseEmbeddingVector(raw: unknown): number[] | null {
  let candidate: unknown = raw;

  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed.startsWith('[')) {
      return null;
    }
    try {
      candidate = JSON.parse(trimmed);
    } catch {
      return null;
    }
  }

  if (!Array.isArray(candidate) || candidate.length === 0) {
    return null;
  }

  const parsed: number[] = [];
  for (const item of candidate) {
    const num = typeof item === 'number' ? item : Number(item);
    if (!Number.isFinite(num)) {
      return null;
    }
    parsed.push(num);
  }

  return parsed;
}

/**
 * Computes the Euclidean (L2) norm of an embedding vector once for reuse.
 */
export function computeVectorNorm(vec: number[]): number {
  let sumSq = 0;
  for (let i = 0; i < vec.length; i++) {
    sumSq += vec[i] * vec[i];
  }
  return Math.sqrt(sumSq);
}

/**
 * Computes cosine similarity using precomputed L2 norms to avoid repeated
 * square-root and magnitude calculations inside O(N^2) comparison loops.
 */
export function cosineSimilarityWithNorms(
  a: number[],
  normA: number,
  b: number[],
  normB: number
): number {
  if (a.length === 0 || a.length !== b.length || normA === 0 || normB === 0) {
    return 0;
  }

  let dot = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
  }

  return dot / (normA * normB);
}

/**
 * Computes cosine similarity between two embedding vectors.
 */
export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length === 0 || a.length !== b.length) {
    return 0;
  }

  return cosineSimilarityWithNorms(
    a,
    computeVectorNorm(a),
    b,
    computeVectorNorm(b)
  );
}

function getMode(values: string[]): string {
  const counts = new Map<string, number>();
  for (const raw of values) {
    const val = raw.trim();
    if (!val) continue;
    counts.set(val, (counts.get(val) ?? 0) + 1);
  }

  let bestValue = 'Unknown';
  let bestCount = -1;

  for (const [val, count] of counts.entries()) {
    if (
      count > bestCount ||
      (count === bestCount && val.localeCompare(bestValue) < 0)
    ) {
      bestValue = val;
      bestCount = count;
    }
  }

  return bestValue;
}

function extractRecurringKeywords(grievances: Grievance[]): string[] {
  const docFrequency = new Map<string, number>();

  for (const grievance of grievances) {
    const tokens = grievance.redacted_text.match(/[\p{L}\p{M}]+/gu) ?? [];
    const uniqueInDoc = new Set<string>();

    for (const token of tokens) {
      const normalized = token.toLowerCase();
      if (normalized.length < 3) continue;
      if (STOPWORDS.has(normalized)) continue;
      uniqueInDoc.add(normalized);
    }

    for (const term of uniqueInDoc) {
      docFrequency.set(term, (docFrequency.get(term) ?? 0) + 1);
    }
  }

  return Array.from(docFrequency.entries())
    .filter(([, count]) => count >= 2)
    .sort((a, b) => {
      if (b[1] !== a[1]) return b[1] - a[1];
      return a[0].localeCompare(b[0]);
    })
    .slice(0, 8)
    .map(([term]) => term);
}

function buildDiscoveryGroup(
  members: GrievanceWithEmbedding[]
): DiscoveryGroup {
  const sortedMembers = [...members].sort((a, b) =>
    a.ticket_code.localeCompare(b.ticket_code)
  );
  const complaintCount = sortedMembers.length;

  let similaritySum = 0;
  let pairCount = 0;
  for (let i = 0; i < sortedMembers.length; i++) {
    const vecI = sortedMembers[i].embedding;
    const normI = sortedMembers[i].norm ?? computeVectorNorm(vecI);
    for (let j = i + 1; j < sortedMembers.length; j++) {
      const vecJ = sortedMembers[j].embedding;
      const normJ = sortedMembers[j].norm ?? computeVectorNorm(vecJ);
      similaritySum += cosineSimilarityWithNorms(vecI, normI, vecJ, normJ);
      pairCount += 1;
    }
  }

  const meanPairwiseSimilarity =
    pairCount > 0 ? similaritySum / pairCount : 0;

  const districtDistribution: Record<string, number> = {};
  for (const item of sortedMembers) {
    const dist = item.district || 'Unknown';
    districtDistribution[dist] = (districtDistribution[dist] ?? 0) + 1;
  }

  const dominantDistrict = getMode(sortedMembers.map((g) => g.district));
  const dominantDepartment = getMode(sortedMembers.map((g) => g.department));
  const dominantCategory = getMode(sortedMembers.map((g) => g.category));
  const recurringKeywords = extractRecurringKeywords(sortedMembers);

  const timestamps = sortedMembers
    .map((g) => Date.parse(g.created_at))
    .filter((ts) => !Number.isNaN(ts));
  const timeSpanHours =
    timestamps.length >= 2
      ? Math.round(
          ((Math.max(...timestamps) - Math.min(...timestamps)) /
            (1000 * 60 * 60)) *
            10
        ) / 10
      : 0;

  let sufficiencyStatus: DiscoveryGroup['sufficiencyStatus'] = 'Sufficient';
  let insufficiencyReason: string | null = null;

  if (complaintCount < MIN_CLUSTER_SIZE) {
    sufficiencyStatus = 'Insufficient evidence';
    insufficiencyReason =
      'Only 1 isolated complaint found; at least 2 semantically related grievances are required before hypothesizing a systemic root cause.';
  } else if (meanPairwiseSimilarity < DISCOVERY_SUFFICIENCY_MIN_SIMILARITY) {
    sufficiencyStatus = 'Insufficient evidence';
    insufficiencyReason = `Mean pairwise semantic similarity (${(
      meanPairwiseSimilarity * 100
    ).toFixed(
      1
    )}%) is below the ${(DISCOVERY_SUFFICIENCY_MIN_SIMILARITY * 100).toFixed(
      0
    )}% coherence threshold; complaints are too weakly related to hypothesize a shared root cause.`;
  }

  return {
    groupId: sortedMembers.map((m) => m.ticket_code).join('__'),
    grievances: sortedMembers,
    complaintCount,
    meanPairwiseSimilarity,
    dominantDistrict,
    districtDistribution,
    dominantDepartment,
    dominantCategory,
    recurringKeywords,
    timeSpanHours,
    sufficiencyStatus,
    insufficiencyReason,
  };
}

/**
 * Deterministic connected-components grouping over unassigned grievances
 * (`cluster_id === null`) using pairwise cosine similarity >= 0.72, followed
 * by an explicit Evidence Sufficiency Gate (>= 2 complaints and >= 0.70 mean similarity).
 */
export function discoverUnassignedCandidateGroups(
  unassignedGrievances: Grievance[],
  embeddingMap: Map<string, number[]>
): DiscoveryAnalysisResult {
  const missingEmbeddingTickets: Grievance[] = [];
  const withEmbeddings: GrievanceWithEmbedding[] = [];

  const sortedInput = [...unassignedGrievances]
    .filter((g) => g.cluster_id === null)
    .sort((a, b) => a.ticket_code.localeCompare(b.ticket_code));

  for (const grievance of sortedInput) {
    const embedding =
      embeddingMap.get(grievance.id) ??
      parseEmbeddingVector(grievance.embedding);

    if (!embedding || embedding.length === 0) {
      missingEmbeddingTickets.push(grievance);
      continue;
    }

    withEmbeddings.push({
      ...grievance,
      embedding,
      norm: computeVectorNorm(embedding),
    });
  }

  const n = withEmbeddings.length;
  const visited = new Array<boolean>(n).fill(false);
  const components: GrievanceWithEmbedding[][] = [];

  for (let i = 0; i < n; i++) {
    if (visited[i]) continue;
    visited[i] = true;
    const queue: number[] = [i];
    const component: GrievanceWithEmbedding[] = [];

    while (queue.length > 0) {
      const currentIdx = queue.shift()!;
      const current = withEmbeddings[currentIdx];
      const currentNorm = current.norm ?? computeVectorNorm(current.embedding);
      component.push(current);

      for (let neighborIdx = 0; neighborIdx < n; neighborIdx++) {
        if (visited[neighborIdx]) continue;
        const neighbor = withEmbeddings[neighborIdx];
        const neighborNorm =
          neighbor.norm ?? computeVectorNorm(neighbor.embedding);
        const sim = cosineSimilarityWithNorms(
          current.embedding,
          currentNorm,
          neighbor.embedding,
          neighborNorm
        );
        if (sim >= DISCOVERY_SIMILARITY_THRESHOLD) {
          visited[neighborIdx] = true;
          queue.push(neighborIdx);
        }
      }
    }

    components.push(component);
  }

  const groups = components.map(buildDiscoveryGroup);
  const sufficientGroups = groups
    .filter((g) => g.sufficiencyStatus === 'Sufficient')
    .sort((a, b) => {
      if (b.complaintCount !== a.complaintCount) {
        return b.complaintCount - a.complaintCount;
      }
      return b.meanPairwiseSimilarity - a.meanPairwiseSimilarity;
    });

  const insufficientGroups = groups
    .filter((g) => g.sufficiencyStatus === 'Insufficient evidence')
    .sort((a, b) => b.complaintCount - a.complaintCount);

  return {
    sufficientGroups,
    insufficientGroups,
    missingEmbeddingTickets,
  };
}
