/**
 * T-44 / FR-08: the browser side of API-01. Turns every response into one of
 * the widget's states (DESIGN.md state vocabulary). Zod-free: it ships in the
 * chat island's bundle.
 */
export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export type ChatResult =
  | { ok: true; reply: string }
  | { ok: false; kind: 'rate-limited'; retryAfter?: number }
  | { ok: false; kind: 'unavailable' }
  | { ok: false; kind: 'offline' };

/** SRS API-01: at most 10 turns, each at most 1,000 characters. */
export const MAX_TURNS = 10;
export const MAX_TURN_CHARS = 1000;

type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

/** The last ≤ 10 messages, starting with a user turn (the API drops leading assistant turns). */
export function historyForRequest(messages: readonly ChatMessage[]): ChatMessage[] {
  const recent = messages.slice(-MAX_TURNS);
  const first = recent.findIndex((m) => m.role === 'user');
  return first === -1 ? [] : recent.slice(first);
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

export async function sendChat(
  messages: readonly ChatMessage[],
  fetchImpl: FetchLike = (input, init) => fetch(input, init),
): Promise<ChatResult> {
  let res: Response;
  try {
    res = await fetchImpl('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages }),
    });
  } catch {
    return { ok: false, kind: 'offline' };
  }

  let body: unknown;
  try {
    body = await res.json();
  } catch {
    return { ok: false, kind: 'unavailable' };
  }

  if (isRecord(body) && body['ok'] === true && isRecord(body['data'])) {
    const reply = body['data']['reply'];
    if (typeof reply === 'string' && reply.trim() !== '') return { ok: true, reply };
  }
  if (isRecord(body) && isRecord(body['error']) && body['error']['code'] === 'RATE_LIMITED') {
    const retryAfter = body['error']['retryAfter'];
    return typeof retryAfter === 'number'
      ? { ok: false, kind: 'rate-limited', retryAfter }
      : { ok: false, kind: 'rate-limited' };
  }
  return { ok: false, kind: 'unavailable' };
}
