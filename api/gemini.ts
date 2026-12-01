import { GoogleGenAI, Type } from '@google/genai';
import type { IncomingMessage, ServerResponse } from 'node:http';

export interface GrievanceAnalysis {
  language: string;
  department: string;
  category: string;
  summary_en: string;
  summary_hi: string;
}

type GeminiAction = 'embed' | 'analyze';

interface GeminiRequestBody {
  action: GeminiAction;
  text: string;
}

type NodeRequestWithBody = IncomingMessage & { body?: unknown };

const MAX_TEXT_LENGTH = 4000;
const MAX_BODY_BYTES = 64 * 1024;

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

function validateRequestBody(raw: unknown): GeminiRequestBody {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new BadRequestError('Request body must be a JSON object.');
  }

  const candidate = raw as Record<string, unknown>;
  const action = candidate.action;
  const text = candidate.text;

  if (action !== 'embed' && action !== 'analyze') {
    throw new BadRequestError('Invalid action. Expected "embed" or "analyze".');
  }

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

/**
 * Shared Node HTTP request handler used both by the Vercel Serverless Function
 * and the Vite local dev middleware.
 */
export async function handleGeminiRequest(
  req: NodeRequestWithBody,
  res: ServerResponse,
  apiKeyOverride?: string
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

  const apiKey = (apiKeyOverride ?? process.env.GEMINI_API_KEY)?.trim();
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

    const result = await analyzeGrievance(ai, body.text);
    sendJson(res, 200, { result });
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
  await handleGeminiRequest(req, res, process.env.GEMINI_API_KEY);
}
