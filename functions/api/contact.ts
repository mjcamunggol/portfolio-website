/**
 * `POST /api/contact` (API-02, architecture §5.3).
 *
 * Sends one email to the owner (`GMAIL_RECIPIENT_EMAIL`) with `Reply-To` set
 * to the visitor. There is no confirmation email to the visitor (ADR-06).
 * A filled honeypot or a refused Turnstile token is BOT_CHECK_FAILED. The
 * per-IP limit (3 per hour) fails open when KV is down, so Turnstile alone
 * guards the form then (FM-04). Nothing the visitor sends is stored or logged.
 *
 * Order: method → origin → env → size → parse → honeypot → Turnstile →
 * rate limit → send.
 */
import { z } from 'zod';
import { loadContactEnv, type ContactEnv, type RawEnv } from '../_lib/env.ts';
import { escapeHtml, sendMail, type MailMessage } from '../_lib/gmail.ts';
import { ApiError, assertMethod, handle, ok, parseWith, readJson } from '../_lib/http.ts';
import { assertOrigin } from '../_lib/origin.ts';
import { consume, ipSubject, RULES } from '../_lib/ratelimit.ts';
import { verifyTurnstile } from '../_lib/turnstile.ts';

const ROUTE = '/api/contact';
/** SRS §4.2 API-02 body limit. */
const MAX_BODY_BYTES = 16 * 1024;

// Only `message` may span lines; the rest end up in mail headers.
// eslint-disable-next-line no-control-regex
const SINGLE_LINE = /^[^\u0000-\u001F\u007F\u0085\u2028\u2029]*$/;
const singleLine = (min: number, max: number) =>
  z
    .string()
    .trim()
    .min(min, 'Required')
    .max(max, `At most ${max} characters`)
    .regex(SINGLE_LINE, 'Must be a single line');

const contactSchema = z.strictObject({
  name: singleLine(1, 100),
  email: z.string().trim().max(254, 'At most 254 characters').pipe(z.email('Invalid email')),
  subject: singleLine(1, 150),
  message: z
    .string()
    .transform((m) => m.replaceAll('\u0000', '').trim())
    .pipe(z.string().min(10, 'At least 10 characters').max(5000, 'At most 5,000 characters')),
  /** Honeypot: people never see it, so it must stay empty. */
  company: z.string().max(200).optional(),
  turnstileToken: z.string().min(1, 'Complete the bot check').max(2048),
});

export type ContactRequest = z.output<typeof contactSchema>;

/** `MC-YYYYMMDD-XXXXXX` (SRS API-02): the UTC date and 6 random uppercase hex digits. */
export function newReferenceId(now = new Date()): string {
  const ymd = now.toISOString().slice(0, 10).replaceAll('-', '');
  const hex = [...crypto.getRandomValues(new Uint8Array(3))]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();
  return `MC-${ymd}-${hex}`;
}

/** The owner's local time, as v1 showed it. */
function manilaTime(date: Date): string {
  return `${new Intl.DateTimeFormat('en-PH', {
    timeZone: 'Asia/Manila',
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date)} PHT`;
}

export interface OwnerEmailInput {
  referenceId: string;
  name: string;
  email: string;
  subject: string;
  message: string;
  submittedAt: Date;
}

/** The owner notification. Every visitor value in the HTML goes through `escapeHtml`. */
export function buildOwnerEmail(
  input: OwnerEmailInput,
  config: Pick<ContactEnv, 'GMAIL_SENDER_EMAIL' | 'GMAIL_SENDER_NAME' | 'GMAIL_RECIPIENT_EMAIL'>,
): MailMessage {
  const received = manilaTime(input.submittedAt);
  const replyHref = `mailto:${encodeURIComponent(input.email)}?subject=${encodeURIComponent(
    `Re: ${input.subject} [${input.referenceId}]`,
  )}`;
  const rows: [string, string][] = [
    ['Reference', input.referenceId],
    ['Name', input.name],
    ['Email', input.email],
    ['Subject', input.subject],
    ['Received', received],
  ];

  const text = [
    'New message from the portfolio contact form.',
    '',
    ...rows.map(([label, value]) => `${label}: ${value}`),
    '',
    'Message:',
    input.message,
    '',
    'Reply to this email to answer the visitor directly.',
  ].join('\n');

  const html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8" /><title>New portfolio message ${escapeHtml(input.referenceId)}</title></head>
<body style="margin:0;padding:24px;background:#eef3f6;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;color:#0e1420;">
  <div style="max-width:600px;margin:0 auto;background:#ffffff;border:1px solid #d5e4e2;border-radius:12px;padding:24px;">
    <p style="margin:0 0 8px;font-size:12px;letter-spacing:0.08em;text-transform:uppercase;color:#137a6f;">New portfolio message</p>
    <h1 style="margin:0 0 16px;font-size:20px;line-height:1.3;">${escapeHtml(input.subject)}</h1>
    <table role="presentation" cellpadding="0" cellspacing="0" style="font-size:14px;line-height:1.6;margin-bottom:16px;">
${rows
  .map(
    ([label, value]) =>
      `      <tr><td style="padding:2px 16px 2px 0;color:#64748b;">${escapeHtml(label)}</td><td>${escapeHtml(value)}</td></tr>`,
  )
  .join('\n')}
    </table>
    <div style="white-space:pre-wrap;word-break:break-word;background:#f8fafc;border-left:4px solid #29aa9b;border-radius:6px;padding:14px 16px;font-size:14px;line-height:1.7;">${escapeHtml(input.message)}</div>
    <p style="margin:20px 0 0;"><a href="${escapeHtml(replyHref)}" style="color:#137a6f;font-weight:600;">Reply to ${escapeHtml(input.name)}</a></p>
  </div>
</body>
</html>`;

  return {
    from: { name: config.GMAIL_SENDER_NAME, email: config.GMAIL_SENDER_EMAIL },
    to: { name: config.GMAIL_SENDER_NAME, email: config.GMAIL_RECIPIENT_EMAIL },
    replyTo: { name: input.name, email: input.email },
    subject: `[Portfolio Inquiry] ${input.subject} — ${input.name} [${input.referenceId}]`,
    text,
    html,
  };
}

interface ContactContext {
  request: Request;
  env: RawEnv;
}

export const onRequest = handle<ContactContext>(ROUTE, async ({ request, env, reqId }) => {
  assertMethod(request, ['POST']);
  assertOrigin(request);
  const config = loadContactEnv(env);

  const body = parseWith(contactSchema, await readJson(request, MAX_BODY_BYTES));
  if (body.company !== undefined && body.company.trim() !== '') {
    throw new ApiError('BOT_CHECK_FAILED');
  }

  const ip = request.headers.get('CF-Connecting-IP')?.trim();
  await verifyTurnstile(config.TURNSTILE_SECRET_KEY, body.turnstileToken, ip);
  await consume(
    config.RATE_LIMIT,
    RULES.contactPerIp,
    await ipSubject(request, config.RATE_LIMIT_SALT),
  );

  const submittedAt = new Date();
  const referenceId = newReferenceId(submittedAt);
  await sendMail(
    {
      clientId: config.GMAIL_CLIENT_ID,
      clientSecret: config.GMAIL_CLIENT_SECRET,
      refreshToken: config.GMAIL_REFRESH_TOKEN,
    },
    buildOwnerEmail({ ...body, referenceId, submittedAt }, config),
  );
  return ok(reqId, { referenceId });
});
