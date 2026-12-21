import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { themeScriptHash } from '../../src/lib/theme.ts';

type Rules = Map<string, Map<string, string>>;

/** Parses Cloudflare Pages `_headers`: an unindented path, then indented `Name: value` lines. */
function readHeaders(): Rules {
  const rules: Rules = new Map();
  let current: Map<string, string> | undefined;
  for (const raw of readFileSync('public/_headers', 'utf8').split(/\r?\n/)) {
    if (raw.trim() === '' || raw.trim().startsWith('#')) continue;
    if (!/^\s/.test(raw)) {
      expect(rules.has(raw.trim()), `duplicate path ${raw}`).toBe(false);
      current = new Map();
      rules.set(raw.trim(), current);
      continue;
    }
    const match = /^\s+([A-Za-z-]+):\s*(.+)$/.exec(raw);
    expect(match, `bad header line: ${raw}`).not.toBeNull();
    expect(current, `header before any path: ${raw}`).toBeDefined();
    const [, name = '', value = ''] = match ?? [];
    expect(current?.has(name.toLowerCase()), `duplicate ${name}`).toBe(false);
    current?.set(name.toLowerCase(), value.trim());
  }
  return rules;
}

function directives(csp: string): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const part of csp.split(';')) {
    const [name, ...values] = part.trim().split(/\s+/);
    if (!name) continue;
    expect(map.has(name), `duplicate directive ${name}`).toBe(false);
    map.set(name, values);
  }
  return map;
}

/** SRS §6.2, with the hash of the inline theme script (T-30). */
const CSP: Record<string, string[]> = {
  'default-src': ["'self'"],
  'script-src': [
    "'self'",
    'https://challenges.cloudflare.com',
    'https://static.cloudflareinsights.com',
    themeScriptHash(),
  ],
  'connect-src': ["'self'", 'https://cloudflareinsights.com'],
  'frame-src': ['https://challenges.cloudflare.com'],
  'img-src': ["'self'", 'data:'],
  'media-src': ["'self'"],
  'object-src': ["'none'"],
  'base-uri': ["'self'"],
  'frame-ancestors': ["'none'"],
};

describe('T-29 public/_headers (SRS §6.2, NFR-04)', () => {
  const rules = readHeaders();
  const all = rules.get('/*');

  it('has rules for every page and for /studio*', () => {
    expect([...rules.keys()].sort()).toEqual(['/*', '/studio*']);
  });

  it('sends the CSP in Report-Only mode until T-54, never both', () => {
    expect(all?.has('content-security-policy-report-only')).toBe(true);
    expect(all?.has('content-security-policy')).toBe(false);
  });

  it('has exactly the SRS §6.2 CSP directives', () => {
    const csp = directives(all?.get('content-security-policy-report-only') ?? '');
    expect(Object.fromEntries(csp)).toEqual(CSP);
  });

  it('never allows unsafe-inline, unsafe-eval or wildcards in the CSP', () => {
    const csp = all?.get('content-security-policy-report-only') ?? '';
    expect(csp).not.toMatch(/unsafe-inline|unsafe-eval|unsafe-hashes|\s\*(\s|;|$)|https?:(\s|;|$)/);
  });

  it('sets the other SRS §6.2 headers on every page', () => {
    expect(all?.get('strict-transport-security')).toBe('max-age=31536000; includeSubDomains');
    expect(all?.get('x-content-type-options')).toBe('nosniff');
    expect(all?.get('referrer-policy')).toBe('strict-origin-when-cross-origin');
    expect(all?.get('permissions-policy')).toBe('camera=(), microphone=(), geolocation=()');
  });

  it('blocks framing with X-Frame-Options while frame-ancestors only reports', () => {
    expect(all?.get('x-frame-options')).toBe('DENY');
  });

  it('keeps Studio out of search engines and caches', () => {
    const studio = rules.get('/studio*');
    expect(studio?.get('x-robots-tag')).toBe('noindex, nofollow, noarchive');
    expect(studio?.get('cache-control')).toBe('no-store');
  });

  it('sets no cookies', () => {
    for (const headers of rules.values()) expect(headers.has('set-cookie')).toBe(false);
  });
});
