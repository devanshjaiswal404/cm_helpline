export interface GrievanceAnalysis {
  language: string;
  department: string;
  category: string;
  summary_en: string;
  summary_hi: string;
}

interface GeminiEmbedResponse {
  embedding?: number[];
  error?: string;
}

interface GeminiAnalyzeResponse {
  result?: GrievanceAnalysis;
  error?: string;
}

async function postGeminiProxy<T extends { error?: string }>(
  action: 'embed' | 'analyze',
  text: string
): Promise<T> {
  const response = await fetch('/api/gemini', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ action, text }),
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

/**
 * Generates a 768-dimensional embedding vector via the server-side /api/gemini endpoint.
 */
export async function getEmbedding(text: string): Promise<number[]> {
  const data = await postGeminiProxy<GeminiEmbedResponse>('embed', text);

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
  const data = await postGeminiProxy<GeminiAnalyzeResponse>(
    'analyze',
    redactedText
  );

  if (!data.result) {
    throw new Error(
      'Empty response received from Gemini during grievance analysis.'
    );
  }

  return data.result;
}
