import { describe, expect, it, vi } from 'vitest';
import {
  submitContact,
  validateContact,
  type ContactFields,
} from '../../src/lib/contact-client.ts';

const good: ContactFields = {
  name: 'Ana Cruz',
  email: 'ana@example.com',
  subject: 'Automation help',
  message: 'Can you automate our weekly report?',
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

describe('T-45 contact form validation (FR-09, API-02 limits)', () => {
  it('accepts a valid message', () => {
    expect(validateContact(good)).toEqual({});
  });

  it('flags each field with a reason a visitor can act on', () => {
    expect(validateContact({ name: ' ', email: 'nope', subject: '', message: 'short' })).toEqual({
      name: 'Enter your name.',
      email: 'Enter an email address like name@example.com.',
      subject: 'Enter a subject.',
      message: 'Write at least 10 characters.',
    });
  });

  it('enforces the API length limits and single-line fields', () => {
    const errors = validateContact({
      name: 'a'.repeat(101),
      email: `${'a'.repeat(250)}@x.co`,
      subject: 'line one\nline two',
      message: 'x'.repeat(5001),
    });
    expect(errors).toEqual({
      name: 'Keep your name under 100 characters.',
      email: 'Keep the email under 254 characters.',
      subject: 'Keep the subject on one line.',
      message: 'Keep the message under 5,000 characters.',
    });
  });
});

describe('T-45 contact submit (API-02)', () => {
  const payload = { ...good, company: '', turnstileToken: 'token' };

  it('returns the reference ID', async () => {
    const fetchImpl = vi.fn(async () =>
      json(200, { ok: true, data: { referenceId: 'MC-20261221-ABC123' } }),
    );
    await expect(submitContact(payload, fetchImpl)).resolves.toEqual({
      ok: true,
      referenceId: 'MC-20261221-ABC123',
    });
    expect(fetchImpl).toHaveBeenCalledWith('/api/contact', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  });

  it('maps every error code to a form state', async () => {
    const cases: [number, unknown, unknown][] = [
      [
        422,
        {
          ok: false,
          error: { code: 'VALIDATION_FAILED', message: 'x', fields: { email: 'Invalid email' } },
        },
        { ok: false, kind: 'invalid', fields: { email: 'Invalid email' } },
      ],
      [
        403,
        { ok: false, error: { code: 'BOT_CHECK_FAILED', message: 'x' } },
        { ok: false, kind: 'bot' },
      ],
      [
        429,
        { ok: false, error: { code: 'RATE_LIMITED', message: 'x', retryAfter: 1800 } },
        { ok: false, kind: 'rate-limited', retryAfter: 1800 },
      ],
      [
        502,
        { ok: false, error: { code: 'UPSTREAM_ERROR', message: 'x' } },
        { ok: false, kind: 'unavailable' },
      ],
      [
        503,
        { ok: false, error: { code: 'MISCONFIGURED', message: 'x' } },
        { ok: false, kind: 'unavailable' },
      ],
    ];
    for (const [status, body, expected] of cases) {
      await expect(
        submitContact(
          payload,
          vi.fn(async () => json(status, body)),
        ),
      ).resolves.toEqual(expected);
    }
  });

  it('maps a network failure to offline', async () => {
    const fetchImpl = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    });
    await expect(submitContact(payload, fetchImpl)).resolves.toEqual({
      ok: false,
      kind: 'offline',
    });
  });
});
