import { redactPII } from './privacy';
import { supabase } from './supabase';

export interface GrievanceAnalysis {
  language: string;
  department: string;
  category: string;
  summary_en: string;
  summary_hi: string;
}

export interface DiscoveryComplaintPayload {
  ticket_id: string;
  district: string;
  department: string;
  category: string;
  redacted_text: string;
  created_at: string;
}

export interface DiscoveryPatternPayload {
  meanSimilarity: number;
  recurringKeywords: string[];
  dominantDistrict: string;
  dominantDepartment: string;
  dominantCategory: string;
}

export interface RootCauseHypothesis {
  hypothesis_title_en: string;
  hypothesis_title_hi: string;
  root_cause_hypothesis_en: string;
  root_cause_hypothesis_hi: string;
  recommended_action_en: string;
  recommended_action_hi: string;
  confidence_level: 'Low' | 'Medium' | 'High';
  confidence_score: number;
  uncertainty_notes: string;
  evidence_citations: string[];
}

interface GeminiEmbedResponse {
  embedding?: number[];
  error?: string;
}

interface GeminiAnalyzeResponse {
  result?: GrievanceAnalysis;
  error?: string;
}

interface GeminiDiscoverResponse {
  result?: RootCauseHypothesis;
  error?: string;
}

async function postGeminiProxy<T extends { error?: string }>(
  payload: Record<string, unknown>
): Promise<T> {
  const {
    data: { session },
  } = await supabase.auth.getSession();

  let accessToken = session?.access_token;

  if (
    !session ||
    !session.expires_at ||
    session.expires_at * 1000 <= Date.now() + 60_000 ||
    !accessToken
  ) {
    const { data: refreshed, error: refreshError } =
      await supabase.auth.refreshSession();

    if (refreshError || !refreshed.session?.access_token) {
      throw new Error(
        refreshError?.message
          ? `Authentication required: ${refreshError.message}`
          : 'Authentication required: please sign in before calling Gemini services.'
      );
    }

    accessToken = refreshed.session.access_token;
  }

  const response = await fetch('/api/gemini', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(payload),
  });

  let data: T | null = null;
  try {
    data = (await response.json()) as T;
  } catch {
    data = null;
  }

  if (!response.ok) {
    throw new Error(
      data?.error ?? `Gemini proxy request failed with status ${response.status}.`
    );
  }

  if (!data) {
    throw new Error('Invalid response received from Gemini proxy.');
  }

  return data;
}

function ensureRedacted(text: string): string {
  return redactPII(text).redactedText;
}

/**
 * Generates a 768-dimensional embedding vector via the server-side /api/gemini endpoint.
 */
export async function getEmbedding(text: string): Promise<number[]> {
  const sanitizedText = ensureRedacted(text);
  const data = await postGeminiProxy<GeminiEmbedResponse>({
    action: 'embed',
    text: sanitizedText,
  });

  if (!Array.isArray(data.embedding) || data.embedding.length === 0) {
    throw new Error('Failed to generate embedding from Gemini API.');
  }

  return data.embedding;
}

/**
 * Classifies and summarizes a PII-redacted MP CM Helpline 181 grievance
 * via the server-side /api/gemini endpoint and returns structured bilingual JSON.
 */
export async function analyzeIncomingGrievance(
  redactedText: string
): Promise<GrievanceAnalysis> {
  const sanitizedText = ensureRedacted(redactedText);
  const data = await postGeminiProxy<GeminiAnalyzeResponse>({
    action: 'analyze',
    text: sanitizedText,
  });

  if (!data.result) {
    throw new Error(
      'Empty response received from Gemini during grievance analysis.'
    );
  }

  return data.result;
}

/**
 * Generates an explainable, unverified root-cause hypothesis from a coherent group
 * of unassigned grievances via the server-side /api/gemini endpoint.
 */
export async function generateRootCauseHypothesis(payload: {
  complaints: DiscoveryComplaintPayload[];
  patterns: DiscoveryPatternPayload;
}): Promise<RootCauseHypothesis> {
  const sanitizedComplaints = payload.complaints.map((c) => ({
    ...c,
    redacted_text: ensureRedacted(c.redacted_text),
  }));

  const data = await postGeminiProxy<GeminiDiscoverResponse>({
    action: 'discover_root_cause',
    complaints: sanitizedComplaints,
    patterns: payload.patterns,
  });

  if (!data.result) {
    throw new Error(
      'Empty response received from Gemini during root-cause discovery.'
    );
  }

  return data.result;
}
