import { GoogleGenAI, Type } from '@google/genai';
import { createClient } from '@supabase/supabase-js';
import type { IncomingMessage, ServerResponse } from 'node:http';

export interface GrievanceAnalysis {
  language: string;
  department: string;
  category: string;
  summary_en: string;
  summary_hi: string;
}

export interface DiscoveryComplaintInput {
  ticket_id: string;
  district: string;
  department: string;
  category: string;
  redacted_text: string;
  created_at: string;
}

export interface DiscoveryPatternInput {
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

type GeminiRequestBody =
  | { action: 'embed'; text: string }
  | { action: 'analyze'; text: string }
  | {
      action: 'discover_root_cause';
      complaints: DiscoveryComplaintInput[];
      patterns: DiscoveryPatternInput;
    };

type NodeRequestWithBody = IncomingMessage & { body?: unknown };

const MAX_TEXT_LENGTH = 4000;
const MAX_BODY_BYTES = 256 * 1024;
const MIN_DISCOVERY_COMPLAINTS = 2;
const MAX_DISCOVERY_COMPLAINTS = 20;

class BadRequestError extends Error {
  readonly statusCode: number;

  constructor(message: string, statusCode = 400) {
    super(message);
    this.statusCode = statusCode;
  }
}

function sendJson(
  res: ServerResponse,
  statusCode: number,
  payload: unknown,
  extraHeaders?: Record<string, string>
): void {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-store');
  if (extraHeaders) {
    for (const [key, value] of Object.entries(extraHeaders)) {
      res.setHeader(key, value);
    }
  }
  res.end(JSON.stringify(payload));
}

async function readJsonBody(req: NodeRequestWithBody): Promise<unknown> {
  if (req.body !== undefined) {
    if (Buffer.isBuffer(req.body)) {
      const rawBufferBody = req.body.toString('utf8').trim();
      if (!rawBufferBody) {
        throw new BadRequestError('Request body must be a JSON object.');
      }
      try {
        return JSON.parse(rawBufferBody);
      } catch {
        throw new BadRequestError('Invalid JSON request body.');
      }
    }

    if (typeof req.body === 'string') {
      const trimmed = req.body.trim();
      if (!trimmed) {
        throw new BadRequestError('Request body must be a JSON object.');
      }
      try {
        return JSON.parse(trimmed);
      } catch {
        throw new BadRequestError('Invalid JSON request body.');
      }
    }

    return req.body;
  }

  const chunks: Buffer[] = [];
  let totalBytes = 0;

  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk)
      ? chunk
      : Buffer.from(chunk as string | Uint8Array);
    totalBytes += buffer.byteLength;
    if (totalBytes > MAX_BODY_BYTES) {
      throw new BadRequestError('Request payload is too large.');
    }
    chunks.push(buffer);
  }

  const rawBody = Buffer.concat(chunks).toString('utf8').trim();
  if (!rawBody) {
    throw new BadRequestError('Request body must be a JSON object.');
  }

  try {
    return JSON.parse(rawBody);
  } catch {
    throw new BadRequestError('Invalid JSON request body.');
  }
}

function assertNonEmptyString(value: unknown, fieldName: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new BadRequestError(`Field "${fieldName}" must be a non-empty string.`);
  }
  return value;
}

function validateDiscoverPayload(
  candidate: Record<string, unknown>
): Extract<GeminiRequestBody, { action: 'discover_root_cause' }> {
  const rawComplaints = candidate.complaints;
  const rawPatterns = candidate.patterns;

  if (
    !Array.isArray(rawComplaints) ||
    rawComplaints.length < MIN_DISCOVERY_COMPLAINTS ||
    rawComplaints.length > MAX_DISCOVERY_COMPLAINTS
  ) {
    throw new BadRequestError(
      `Field "complaints" must contain between ${MIN_DISCOVERY_COMPLAINTS} and ${MAX_DISCOVERY_COMPLAINTS} items.`
    );
  }

  const complaints: DiscoveryComplaintInput[] = rawComplaints.map(
    (item, idx) => {
      if (typeof item !== 'object' || item === null || Array.isArray(item)) {
        throw new BadRequestError(
          `Complaint at index ${idx} must be a JSON object.`
        );
      }
      const record = item as Record<string, unknown>;
      const ticket_id = assertNonEmptyString(
        record.ticket_id,
        `complaints[${idx}].ticket_id`
      );
      const redacted_text = assertNonEmptyString(
        record.redacted_text,
        `complaints[${idx}].redacted_text`
      );
      if (redacted_text.length >= MAX_TEXT_LENGTH) {
        throw new BadRequestError(
          `complaints[${idx}].redacted_text must be under ${MAX_TEXT_LENGTH} characters.`
        );
      }
      return {
        ticket_id,
        district: assertNonEmptyString(
          record.district,
          `complaints[${idx}].district`
        ),
        department: assertNonEmptyString(
          record.department,
          `complaints[${idx}].department`
        ),
        category: assertNonEmptyString(
          record.category,
          `complaints[${idx}].category`
        ),
        redacted_text,
        created_at: assertNonEmptyString(
          record.created_at,
          `complaints[${idx}].created_at`
        ),
      };
    }
  );

  if (
    typeof rawPatterns !== 'object' ||
    rawPatterns === null ||
    Array.isArray(rawPatterns)
  ) {
    throw new BadRequestError('Field "patterns" must be a JSON object.');
  }

  const pat = rawPatterns as Record<string, unknown>;
  const meanSimilarity = pat.meanSimilarity;
  if (
    typeof meanSimilarity !== 'number' ||
    !Number.isFinite(meanSimilarity) ||
    meanSimilarity < 0 ||
    meanSimilarity > 1
  ) {
    throw new BadRequestError(
      'Field "patterns.meanSimilarity" must be a finite number between 0 and 1.'
    );
  }

  if (
    !Array.isArray(pat.recurringKeywords) ||
    pat.recurringKeywords.some((k) => typeof k !== 'string')
  ) {
    throw new BadRequestError(
      'Field "patterns.recurringKeywords" must be an array of strings.'
    );
  }

  const patterns: DiscoveryPatternInput = {
    meanSimilarity,
    recurringKeywords: pat.recurringKeywords as string[],
    dominantDistrict: assertNonEmptyString(
      pat.dominantDistrict,
      'patterns.dominantDistrict'
    ),
    dominantDepartment: assertNonEmptyString(
      pat.dominantDepartment,
      'patterns.dominantDepartment'
    ),
    dominantCategory: assertNonEmptyString(
      pat.dominantCategory,
      'patterns.dominantCategory'
    ),
  };

  return {
    action: 'discover_root_cause',
    complaints,
    patterns,
  };
}

function validateRequestBody(raw: unknown): GeminiRequestBody {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new BadRequestError('Request body must be a JSON object.');
  }

  const candidate = raw as Record<string, unknown>;
  const action = candidate.action;

  if (action === 'discover_root_cause') {
    return validateDiscoverPayload(candidate);
  }

  if (action !== 'embed' && action !== 'analyze') {
    throw new BadRequestError(
      'Invalid action. Expected "embed", "analyze", or "discover_root_cause".'
    );
  }

  const text = candidate.text;
  if (typeof text !== 'string' || text.trim().length === 0) {
    throw new BadRequestError('Field "text" must be a non-empty string.');
  }

  if (text.length >= MAX_TEXT_LENGTH) {
    throw new BadRequestError(
      `Field "text" must be under ${MAX_TEXT_LENGTH} characters.`
    );
  }

  return { action, text };
}

async function generateEmbedding(
  ai: GoogleGenAI,
  text: string
): Promise<number[]> {
  const response = await ai.models.embedContent({
    model: 'gemini-embedding-2',
    contents: text,
    config: {
      outputDimensionality: 768,
    },
  });

  const values = response.embeddings?.[0]?.values;
  if (!values || values.length === 0) {
    throw new Error('Empty embedding vector returned.');
  }

  return values;
}

async function analyzeGrievance(
  ai: GoogleGenAI,
  redactedText: string
): Promise<GrievanceAnalysis> {
  const response = await ai.models.generateContent({
    model: 'gemini-3.5-flash-lite',
    contents: `Analyze the following redacted MP CM Helpline 181 citizen grievance and extract structured metadata.
Return JSON with:
- language: detected primary language (e.g., "Hindi", "English", "Hinglish")
- department: most relevant Madhya Pradesh government department
- category: concise grievance category
- summary_en: clear 1-2 sentence English summary without any PII
- summary_hi: clear 1-2 sentence Hindi (Devanagari) summary without any PII

Grievance text:
${redactedText}`,
    config: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          language: { type: Type.STRING },
          department: { type: Type.STRING },
          category: { type: Type.STRING },
          summary_en: { type: Type.STRING },
          summary_hi: { type: Type.STRING },
        },
        required: [
          'language',
          'department',
          'category',
          'summary_en',
          'summary_hi',
        ],
      },
    },
  });

  const rawText = response.text;
  if (!rawText) {
    throw new Error('Empty analysis response returned.');
  }

  return JSON.parse(rawText) as GrievanceAnalysis;
}

async function discoverRootCauseHypothesis(
  ai: GoogleGenAI,
  complaints: DiscoveryComplaintInput[],
  patterns: DiscoveryPatternInput
): Promise<RootCauseHypothesis> {
  const complaintLines = complaints
    .map(
      (c) =>
        `- [${c.ticket_id}] (${c.district} | ${c.department} | ${c.category} | ${c.created_at}): ${c.redacted_text}`
    )
    .join('\n');

  const response = await ai.models.generateContent({
    model: 'gemini-3.5-flash-lite',
    contents: `You are an advisory root-cause intelligence analyst for Madhya Pradesh CM Helpline 181.
Examine ONLY the provided PII-redacted unassigned grievances and computed recurring patterns below.
Frame your output strictly as an UNVERIFIED AI HYPOTHESIS requiring departmental field verification. Do NOT invent ticket IDs, metrics, or field observations not present in the input.

Computed Recurring Patterns:
- Complaint Count: ${complaints.length}
- Mean Cosine Similarity: ${(patterns.meanSimilarity * 100).toFixed(1)}%
- Dominant District: ${patterns.dominantDistrict}
- Dominant Department: ${patterns.dominantDepartment}
- Dominant Category: ${patterns.dominantCategory}
- Recurring Keywords: ${patterns.recurringKeywords.length > 0 ? patterns.recurringKeywords.join(', ') : 'none'}

Supporting Grievances:
${complaintLines}

Return JSON with:
- hypothesis_title_en: concise English cluster hypothesis title
- hypothesis_title_hi: concise Hindi (Devanagari) cluster hypothesis title
- root_cause_hypothesis_en: 2-3 sentence English hypothesis grounded strictly in the grievances above, noting it requires field verification
- root_cause_hypothesis_hi: 2-3 sentence Hindi (Devanagari) equivalent hypothesis
- recommended_action_en: concrete preventive engineering/administrative verification step in English
- recommended_action_hi: concrete preventive step in Hindi (Devanagari)
- confidence_level: "Low", "Medium", or "High" based on sample size (${complaints.length} tickets) and coherence (${(patterns.meanSimilarity * 100).toFixed(1)}%)
- confidence_score: integer 0-100 calibrated conservatively for small sample sizes
- uncertainty_notes: explicit limitations (e.g., small sample size of ${complaints.length} complaints, correlational text evidence, pending physical site inspection)
- evidence_citations: array of exact ticket_id strings from the input list above that support this hypothesis`,
    config: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          hypothesis_title_en: { type: Type.STRING },
          hypothesis_title_hi: { type: Type.STRING },
          root_cause_hypothesis_en: { type: Type.STRING },
          root_cause_hypothesis_hi: { type: Type.STRING },
          recommended_action_en: { type: Type.STRING },
          recommended_action_hi: { type: Type.STRING },
          confidence_level: {
            type: Type.STRING,
            format: 'enum',
            enum: ['Low', 'Medium', 'High'],
          },
          confidence_score: { type: Type.NUMBER },
          uncertainty_notes: { type: Type.STRING },
          evidence_citations: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
        },
        required: [
          'hypothesis_title_en',
          'hypothesis_title_hi',
          'root_cause_hypothesis_en',
          'root_cause_hypothesis_hi',
          'recommended_action_en',
          'recommended_action_hi',
          'confidence_level',
          'confidence_score',
          'uncertainty_notes',
          'evidence_citations',
        ],
      },
    },
  });

  const rawText = response.text;
  if (!rawText) {
    throw new Error('Empty root-cause hypothesis response returned.');
  }

  const parsed = JSON.parse(rawText) as RootCauseHypothesis;
  const validTicketIds = new Set(complaints.map((c) => c.ticket_id));
  const filteredCitations = Array.isArray(parsed.evidence_citations)
    ? parsed.evidence_citations.filter((id) => validTicketIds.has(id))
    : [];

  const normalizedScore = Number.isFinite(parsed.confidence_score)
    ? Math.max(0, Math.min(100, Math.round(parsed.confidence_score)))
    : 50;

  const normalizedLevel: RootCauseHypothesis['confidence_level'] =
    parsed.confidence_level === 'High' ||
    parsed.confidence_level === 'Medium' ||
    parsed.confidence_level === 'Low'
      ? parsed.confidence_level
      : normalizedScore >= 75
        ? 'High'
        : normalizedScore >= 45
          ? 'Medium'
          : 'Low';

  return {
    ...parsed,
    confidence_level: normalizedLevel,
    confidence_score: normalizedScore,
    evidence_citations:
      filteredCitations.length > 0
        ? filteredCitations
        : complaints.map((c) => c.ticket_id),
  };
}

export interface GeminiHandlerConfig {
  apiKey?: string;
  supabaseUrl?: string;
  supabaseKey?: string;
}

const ALLOWED_ROLES = new Set(['Department Officer', 'PSMD Analyst']);

export function normalizeSupabaseKey(rawKey?: string): string | undefined {
  const cleaned = rawKey
    ?.trim()
    .replace(/^["']|["']$/g, '')
    .trim();
  return cleaned || undefined;
}

export function normalizeSupabaseUrl(rawUrl?: string): string | undefined {
  const cleaned = rawUrl
    ?.trim()
    .replace(/^["']|["']$/g, '')
    .trim()
    .replace(/\/+$/, '')
    .replace(/\/(auth|rest)\/v1$/i, '')
    .replace(/\/+$/, '');
  return cleaned || undefined;
}

function pickNormalizedEnv(
  normalizer: (val?: string) => string | undefined,
  ...values: Array<string | undefined>
): string | undefined {
  for (const value of values) {
    const cleaned = normalizer(value);
    if (cleaned) {
      return cleaned;
    }
  }
  return undefined;
}

function extractBearerToken(req: IncomingMessage): string | null {
  const header = req.headers.authorization;
  const raw = Array.isArray(header) ? header[0] : header;
  if (typeof raw !== 'string') return null;
  const match = /^Bearer\s+(.+)$/i.exec(raw.trim());
  return match?.[1]?.trim() || null;
}

async function verifyAuthorizedCaller(
  req: IncomingMessage,
  supabaseUrl: string | undefined,
  supabaseKey: string | undefined
): Promise<{ status: number; message: string } | null> {
  const token = extractBearerToken(req);
  if (!token) {
    return {
      status: 401,
      message: 'Unauthorized: missing Authorization Bearer token.',
    };
  }

  const cleanUrl = normalizeSupabaseUrl(supabaseUrl);
  const cleanKey = normalizeSupabaseKey(supabaseKey);

  if (!cleanUrl || !cleanKey) {
    console.error('[api/gemini] Supabase URL/key missing for auth verification');
    return {
      status: 500,
      message: 'Server configuration error: authentication service unavailable.',
    };
  }

  try {
    const supabaseClient = createClient(cleanUrl, cleanKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: `Bearer ${token}` } },
    });

    const { data: userData, error: authError } =
      await supabaseClient.auth.getUser(token);

    if (authError || !userData?.user) {
      return {
        status: 401,
        message: `Unauthorized: ${authError?.message || 'invalid or expired session token.'}`,
      };
    }

    const { data: profile, error: profileError } = await supabaseClient
      .from('user_profiles')
      .select('role')
      .eq('id', userData.user.id)
      .maybeSingle();

    if (
      profileError ||
      !profile ||
      typeof profile.role !== 'string' ||
      !ALLOWED_ROLES.has(profile.role)
    ) {
      return {
        status: 403,
        message: 'Forbidden: verified officer or analyst role required.',
      };
    }

    return null;
  } catch (err) {
    console.error(
      '[api/gemini] Auth verification error:',
      err instanceof Error ? err.message : String(err)
    );
    return {
      status: 500,
      message: 'Authentication verification failed.',
    };
  }
}

/**
 * Shared Node HTTP request handler used both by the Vercel Serverless Function
 * and the Vite local dev middleware.
 */
export async function handleGeminiRequest(
  req: NodeRequestWithBody,
  res: ServerResponse,
  configOrApiKey?: string | GeminiHandlerConfig
): Promise<void> {
  if (req.method !== 'POST') {
    sendJson(
      res,
      405,
      { error: 'Method not allowed. Use POST.' },
      { Allow: 'POST' }
    );
    return;
  }

  const config: GeminiHandlerConfig =
    typeof configOrApiKey === 'string'
      ? { apiKey: configOrApiKey }
      : (configOrApiKey ?? {});

  const supabaseUrl = pickNormalizedEnv(
    normalizeSupabaseUrl,
    config.supabaseUrl,
    process.env.SUPABASE_URL,
    process.env.VITE_SUPABASE_URL
  );

  const supabaseKey = pickNormalizedEnv(
    normalizeSupabaseKey,
    config.supabaseKey,
    process.env.SUPABASE_SERVICE_ROLE_KEY,
    process.env.SUPABASE_ANON_KEY,
    process.env.VITE_SUPABASE_ANON_KEY
  );

  const authFailure = await verifyAuthorizedCaller(
    req,
    supabaseUrl,
    supabaseKey
  );
  if (authFailure) {
    sendJson(res, authFailure.status, { error: authFailure.message });
    return;
  }

  let body: GeminiRequestBody;
  try {
    const raw = await readJsonBody(req);
    body = validateRequestBody(raw);
  } catch (err) {
    if (err instanceof BadRequestError) {
      sendJson(res, err.statusCode, { error: err.message });
      return;
    }
    sendJson(res, 400, { error: 'Invalid request payload.' });
    return;
  }

  const apiKey = pickNormalizedEnv(
    normalizeSupabaseKey,
    config.apiKey,
    process.env.GEMINI_API_KEY
  );
  if (!apiKey) {
    console.error('[api/gemini] GEMINI_API_KEY is missing');
    sendJson(res, 500, {
      error: 'Server configuration error: Gemini API key is not configured.',
    });
    return;
  }

  try {
    const ai = new GoogleGenAI({ apiKey });

    if (body.action === 'embed') {
      const embedding = await generateEmbedding(ai, body.text);
      sendJson(res, 200, { embedding });
      return;
    }

    if (body.action === 'analyze') {
      const result = await analyzeGrievance(ai, body.text);
      sendJson(res, 200, { result });
      return;
    }

    if (body.action === 'discover_root_cause') {
      const result = await discoverRootCauseHypothesis(
        ai,
        body.complaints,
        body.patterns
      );
      sendJson(res, 200, { result });
      return;
    }
  } catch (err) {
    console.error(
      '[api/gemini] Upstream error:',
      err instanceof Error ? err.message : String(err)
    );
    sendJson(res, 500, {
      error: 'Failed to process Gemini request.',
    });
  }
}

export default async function handler(
  req: NodeRequestWithBody,
  res: ServerResponse
): Promise<void> {
  await handleGeminiRequest(req, res, {
    apiKey: pickNormalizedEnv(normalizeSupabaseKey, process.env.GEMINI_API_KEY),
    supabaseUrl: pickNormalizedEnv(
      normalizeSupabaseUrl,
      process.env.SUPABASE_URL,
      process.env.VITE_SUPABASE_URL
    ),
    supabaseKey: pickNormalizedEnv(
      normalizeSupabaseKey,
      process.env.SUPABASE_SERVICE_ROLE_KEY,
      process.env.SUPABASE_ANON_KEY,
      process.env.VITE_SUPABASE_ANON_KEY
    ),
  });
}
