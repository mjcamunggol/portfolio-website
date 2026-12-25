/**
 * Cloudflare Turnstile server-side check for the contact form (API-02).
 *
 * A token Cloudflare refuses is BOT_CHECK_FAILED. If siteverify itself cannot
 * be reached or answers oddly, the form cannot be verified, so it is
 * UPSTREAM_ERROR (the UI then shows the email address, NFR-06). Never open.
 */
import { z } from 'zod';
import { ApiError } from './http.ts';

const SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const TIMEOUT_MS = 8_000;

const responseSchema = z.object({ success: z.boolean() });

export async function verifyTurnstile(
  secret: string,
  token: string,
  remoteIp: string | undefined,
): Promise<void> {
  const form = new URLSearchParams({ secret, response: token });
  if (remoteIp !== undefined && remoteIp !== '') form.set('remoteip', remoteIp);

  let response: Response;
  try {
    response = await fetch(SITEVERIFY_URL, {
      method: 'POST',
      body: form,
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
  if (!parsed.data.success) throw new ApiError('BOT_CHECK_FAILED');
}
