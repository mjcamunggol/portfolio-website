/**
 * Typed environment (SRS §7). Each endpoint loads only what it needs through
 * its own loader; anything required that is missing, blank or too weak throws
 * MISCONFIGURED (503). Never falls back to an insecure default (FM-07).
 *
 * The client never learns which value is missing: the 503 message is generic
 * and the log line carries only the code.
 */
import { z } from 'zod';
import { ApiError } from './http.ts';

/** The subset of the Workers KV API that `ratelimit.ts` uses. */
export interface KVNamespaceLike {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
}

/** What the Pages runtime hands a function: string vars and secrets, plus bindings. */
export type RawEnv = Record<string, unknown>;

const secret = z.string().trim().min(1);
/** SESSION_SECRET and RATE_LIMIT_SALT must be ≥ 32 random bytes (SRS §7); ≥ 32 characters is the floor we can check. */
const strongSecret = z.string().trim().min(32);

const optionalVar = z
  .string()
  .trim()
  .optional()
  .transform((v) => (v === undefined || v === '' ? undefined : v));

const kv = z.custom<KVNamespaceLike>(
  (v) =>
    typeof v === 'object' &&
    v !== null &&
    typeof (v as { get?: unknown }).get === 'function' &&
    typeof (v as { put?: unknown }).put === 'function',
);

const rateLimited = {
  RATE_LIMIT: kv,
  RATE_LIMIT_SALT: strongSecret,
};

const chatSchema = z.object({
  ...rateLimited,
  GEMINI_API_KEY: secret,
  GEMINI_MODEL: optionalVar,
});

const DEFAULT_SENDER_EMAIL = 'mjcamunggol@gmail.com';
const DEFAULT_SENDER_NAME = 'Marisa Camunggol';

const contactSchema = z
  .object({
    ...rateLimited,
    TURNSTILE_SECRET_KEY: secret,
    GMAIL_CLIENT_ID: secret,
    GMAIL_CLIENT_SECRET: secret,
    GMAIL_REFRESH_TOKEN: secret,
    GMAIL_SENDER_EMAIL: optionalVar.pipe(z.email().optional()),
    GMAIL_SENDER_NAME: optionalVar,
    GMAIL_RECIPIENT_EMAIL: optionalVar.pipe(z.email().optional()),
  })
  .transform((e) => {
    // v1 defaults, kept (SRS §7). The recipient defaults to the sender.
    const senderEmail = e.GMAIL_SENDER_EMAIL ?? DEFAULT_SENDER_EMAIL;
    return {
      ...e,
      GMAIL_SENDER_EMAIL: senderEmail,
      GMAIL_SENDER_NAME: e.GMAIL_SENDER_NAME ?? DEFAULT_SENDER_NAME,
      GMAIL_RECIPIENT_EMAIL: e.GMAIL_RECIPIENT_EMAIL ?? senderEmail,
    };
  });

const sessionSchema = z.object({
  ...rateLimited,
  SESSION_SECRET: strongSecret,
  STUDIO_ACCESS_CODE: secret,
});

const contentSchema = z.object({
  ...rateLimited,
  SESSION_SECRET: strongSecret,
  GITHUB_TOKEN: secret,
  GITHUB_REPO: optionalVar
    .pipe(
      z
        .string()
        .regex(/^[\w.-]+\/[\w.-]+$/)
        .optional(),
    )
    .transform((v) => v ?? 'mjcamunggol/portfolio-website'),
  GITHUB_BRANCH: optionalVar.transform((v) => v ?? 'main'),
  CONTENT_PATH: optionalVar.transform((v) => v ?? 'src/content/portfolio.json'),
});

export type ChatEnv = z.output<typeof chatSchema>;
export type ContactEnv = z.output<typeof contactSchema>;
export type StudioSessionEnv = z.output<typeof sessionSchema>;
export type StudioContentEnv = z.output<typeof contentSchema>;

function load<S extends z.ZodType>(schema: S, env: unknown): z.output<S> {
  const result = schema.safeParse(env);
  if (!result.success) throw new ApiError('MISCONFIGURED');
  return result.data;
}

/** API-01 `POST /api/chat`. */
export const loadChatEnv = (env: unknown): ChatEnv => load(chatSchema, env);
/** API-02 `POST /api/contact`. */
export const loadContactEnv = (env: unknown): ContactEnv => load(contactSchema, env);
/** API-03 to API-05 `/api/studio/session`. */
export const loadStudioSessionEnv = (env: unknown): StudioSessionEnv => load(sessionSchema, env);
/** API-06 and API-07 `/api/studio/content`. */
export const loadStudioContentEnv = (env: unknown): StudioContentEnv => load(contentSchema, env);
