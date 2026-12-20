/**
 * Gemini `generateContent` client for the chat assistant (API-01).
 *
 * - The key goes in the `x-goog-api-key` header, never in the URL.
 * - No thinking config is sent: the parameter differs by model generation
 *   (`thinkingBudget` vs `thinkingLevel`) and the wrong one is a 400. Note that
 *   `maxOutputTokens` includes thinking tokens, so a thinking-heavy model can
 *   use up the cap and return no text; that is UPSTREAM_ERROR here.
 * - A prompt or reply blocked by Gemini's safety filters is `{ blocked: true }`,
 *   so the caller can answer with a polite refusal (FR-08).
 * - Every other failure (non-2xx including Gemini's own 429, network, timeout,
 *   odd payload) is UPSTREAM_ERROR with a fixed message (FM-05).
 */
import { z } from 'zod';
import { ApiError } from './http.ts';

/** A free-tier Flash alias Google keeps current (the v1 default). */
export const DEFAULT_MODEL = 'gemini-flash-latest';
/** SRS API-01: output is capped at 600 tokens. */
export const MAX_OUTPUT_TOKENS = 600;

const API_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';
const TIMEOUT_MS = 15_000;
const TEMPERATURE = 0.4;
const MODEL_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const BLOCKED_FINISH = new Set(['SAFETY', 'PROHIBITED_CONTENT', 'BLOCKLIST', 'SPII', 'RECITATION']);

export interface GeminiConfig {
  apiKey: string;
  model?: string | undefined;
}

export interface GeminiTurn {
  role: 'user' | 'model';
  text: string;
}

export type GeminiResult = { blocked: false; text: string } | { blocked: true };

const responseSchema = z.object({
  candidates: z
    .array(
      z.object({
        content: z
          .object({
            parts: z
              .array(z.object({ text: z.string().optional(), thought: z.boolean().optional() }))
              .optional(),
          })
          .optional(),
        finishReason: z.string().optional(),
      }),
    )
    .optional(),
  promptFeedback: z.object({ blockReason: z.string().optional() }).optional(),
});

/** Model names come from config; refuse anything that could change the URL path. */
export function resolveModel(model: string | undefined): string {
  const name = model ?? DEFAULT_MODEL;
  if (!MODEL_PATTERN.test(name)) throw new ApiError('MISCONFIGURED');
  return name;
}

export async function generateReply(
  config: GeminiConfig,
  systemInstruction: string,
  turns: readonly GeminiTurn[],
): Promise<GeminiResult> {
  const model = resolveModel(config.model);
  const body = {
    systemInstruction: { parts: [{ text: systemInstruction }] },
    contents: turns.map((t) => ({ role: t.role, parts: [{ text: t.text }] })),
    generationConfig: { maxOutputTokens: MAX_OUTPUT_TOKENS, temperature: TEMPERATURE },
  };

  let response: Response;
  try {
    response = await fetch(`${API_BASE}/${model}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': config.apiKey },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new ApiError('UPSTREAM_ERROR');
  }
  if (!response.ok) throw new ApiError('UPSTREAM_ERROR');

  let json: unknown;
  try {
    json = await response.json();
  } catch {
    throw new ApiError('UPSTREAM_ERROR');
  }
  const parsed = responseSchema.safeParse(json);
  if (!parsed.success) throw new ApiError('UPSTREAM_ERROR');

  if (parsed.data.promptFeedback?.blockReason !== undefined) return { blocked: true };
  const candidate = parsed.data.candidates?.[0];
  if (candidate === undefined) throw new ApiError('UPSTREAM_ERROR');
  if (candidate.finishReason !== undefined && BLOCKED_FINISH.has(candidate.finishReason)) {
    return { blocked: true };
  }

  const text = (candidate.content?.parts ?? [])
    .filter((p) => p.thought !== true)
    .map((p) => p.text ?? '')
    .join('')
    .trim();
  if (text === '') throw new ApiError('UPSTREAM_ERROR');
  return { blocked: false, text };
}
