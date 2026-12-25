/**
 * T-45 / FR-09: the browser side of API-02. Client-side checks mirror the
 * server's limits (functions/api/contact.ts) so most mistakes are caught
 * before a request; the server stays the authority. Zod-free: it ships in
 * the contact island's bundle.
 */
export interface ContactFields {
  name: string;
  email: string;
  subject: string;
  message: string;
}

export type FieldErrors = Partial<Record<keyof ContactFields, string>>;

export type ContactResult =
  | { ok: true; referenceId: string }
  | { ok: false; kind: 'invalid'; fields: Record<string, string> }
  | { ok: false; kind: 'rate-limited'; retryAfter?: number }
  | { ok: false; kind: 'bot' | 'unavailable' | 'offline' };

const SINGLE_LINE = /^[^\r\n]*$/;
// Deliberately loose: the server's z.email() decides.
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateContact(f: ContactFields): FieldErrors {
  const errors: FieldErrors = {};
  const name = f.name.trim();
  const email = f.email.trim();
  const subject = f.subject.trim();
  const message = f.message.replaceAll('\u0000', '').trim();

  if (name === '') errors.name = 'Enter your name.';
  else if (name.length > 100) errors.name = 'Keep your name under 100 characters.';
  else if (!SINGLE_LINE.test(name)) errors.name = 'Keep your name on one line.';

  if (email.length > 254) errors.email = 'Keep the email under 254 characters.';
  else if (!EMAIL.test(email)) errors.email = 'Enter an email address like name@example.com.';

  if (subject === '') errors.subject = 'Enter a subject.';
  else if (subject.length > 150) errors.subject = 'Keep the subject under 150 characters.';
  else if (!SINGLE_LINE.test(subject)) errors.subject = 'Keep the subject on one line.';

  if (message.length < 10) errors.message = 'Write at least 10 characters.';
  else if (message.length > 5000) errors.message = 'Keep the message under 5,000 characters.';

  return errors;
}

type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

export async function submitContact(
  payload: ContactFields & { company: string; turnstileToken: string },
  fetchImpl: FetchLike = (input, init) => fetch(input, init),
): Promise<ContactResult> {
  let res: Response;
  try {
    res = await fetchImpl('/api/contact', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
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
    const id = body['data']['referenceId'];
    if (typeof id === 'string') return { ok: true, referenceId: id };
  }
  const error = isRecord(body) && isRecord(body['error']) ? body['error'] : {};
  switch (error['code']) {
    case 'VALIDATION_FAILED': {
      const raw = isRecord(error['fields']) ? error['fields'] : {};
      const fields: Record<string, string> = {};
      for (const [k, v] of Object.entries(raw)) if (typeof v === 'string') fields[k] = v;
      return { ok: false, kind: 'invalid', fields };
    }
    case 'BOT_CHECK_FAILED':
      return { ok: false, kind: 'bot' };
    case 'RATE_LIMITED':
      return typeof error['retryAfter'] === 'number'
        ? { ok: false, kind: 'rate-limited', retryAfter: error['retryAfter'] }
        : { ok: false, kind: 'rate-limited' };
    default:
      return { ok: false, kind: 'unavailable' };
  }
}
