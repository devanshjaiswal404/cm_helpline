import { GoogleGenAI, Type } from '@google/genai';

export interface GrievanceAnalysis {
  language: string;
  department: string;
  category: string;
  summary_en: string;
  summary_hi: string;
}

let cachedClient: GoogleGenAI | null = null;

function getGenAIClient(): GoogleGenAI {
  if (cachedClient) {
    return cachedClient;
  }

  const apiKey = import.meta.env.VITE_GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'Missing Gemini environment variable: VITE_GEMINI_API_KEY must be set.'
    );
  }

  cachedClient = new GoogleGenAI({ apiKey });
  return cachedClient;
}

/**
 * Generates a 768-dimensional embedding vector using gemini-embedding-2.
 */
export async function getEmbedding(text: string): Promise<number[]> {
  const ai = getGenAIClient();
  const response = await ai.models.embedContent({
    model: 'gemini-embedding-2',
    contents: text,
    config: {
      outputDimensionality: 768,
    },
  });

  const values = response.embeddings?.[0]?.values;
  if (!values || values.length === 0) {
    throw new Error('Failed to generate embedding from Gemini API.');
  }

  return values;
}

/**
 * Classifies and summarizes a PII-redacted MP CM Helpline 181 grievance
 * using gemini-2.5-flash and returns structured bilingual JSON.
 */
export async function analyzeIncomingGrievance(
  redactedText: string
): Promise<GrievanceAnalysis> {
  const ai = getGenAIClient();
  const response = await ai.models.generateContent({
    model: 'gemini-2.5-flash',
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
        required: ['language', 'department', 'category', 'summary_en', 'summary_hi'],
      },
    },
  });

  const raw = response.text;
  if (!raw) {
    throw new Error('Empty response received from Gemini during grievance analysis.');
  }

  return JSON.parse(raw) as GrievanceAnalysis;
}
