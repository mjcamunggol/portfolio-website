/**
 * T-54 / NFR-04, SRS §6.2: finish the enforced CSP for the build that ships.
 *
 * Astro inlines small scripts into the HTML: its island runtime and the
 * client:idle / client:visible / client:load loaders, besides our theme
 * script. An enforced `script-src` without their hashes would stop every
 * island. This step hashes each executable inline script in `dist/**.html`
 * and adds the hashes to `script-src` in `dist/_headers`, so the policy
 * always matches the files it ships with and never needs 'unsafe-inline'.
 *
 * Styles: the policy has no style-src, so inline styles fall back to
 * `default-src 'self'` and are blocked. Astro writes one inline `<style>` per
 * page with an island (`astro-island{display:contents}`); that rule lives in
 * src/styles/global.css instead, and this step removes Astro's copy.
 *
 * It fails the build on markup the policy would silently break: any other
 * `<style>` element, `style` attributes, inline event handlers and
 * `javascript:` URLs.
 */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT = /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi;
/** Script types the browser runs (and CSP governs); JSON-LD and other data blocks are not. */
const EXECUTABLE_TYPES = new Set([
  '',
  'text/javascript',
  'application/javascript',
  'module',
  'importmap',
]);

const typeOf = (attrs: string): string =>
  (/\stype\s*=\s*["']?([^"'\s>]+)/i.exec(attrs)?.[1] ?? '').toLowerCase();

/** `'sha256-…'` for every executable inline script in `html`. */
export function inlineScriptHashes(html: string): string[] {
  const out: string[] = [];
  for (const [, attrs = '', body = ''] of html.matchAll(SCRIPT)) {
    if (/\ssrc\s*=/i.test(attrs) || !EXECUTABLE_TYPES.has(typeOf(attrs))) continue;
    out.push(`'sha256-${createHash('sha256').update(body, 'utf8').digest('base64')}'`);
  }
  return out;
}

/** Astro's island style; global.css carries the same rule. */
export const ASTRO_ISLAND_STYLE =
  '<style>astro-island,astro-slot,astro-static-slot{display:contents}</style>';

/** Remove Astro's inline island style (every copy). */
export function stripIslandStyle(html: string): string {
  return html.split(ASTRO_ISLAND_STYLE).join('');
}

/** Markup an enforced CSP would block without saying so on the page. */
export function unsafeMarkup(html: string): string[] {
  const markup = html.replace(SCRIPT, '');
  const problems: string[] = [];
  if (/<style\b/i.test(markup)) problems.push('an inline <style> element');
  if (/<[a-z][^>]*\sstyle\s*=/i.test(markup)) problems.push('a style="" attribute');
  if (/<[a-z][^>]*\son[a-z]+\s*=/i.test(markup)) problems.push('an inline on…="" handler');
  if (/\shref\s*=\s*["']?\s*javascript:/i.test(markup)) problems.push('a javascript: URL');
  return problems;
}

/**
 * Add `hashes` to the `script-src` of the enforced CSP in a `_headers` file.
 * Throws if there is no enforced CSP with a script-src to add to.
 */
export function withScriptHashes(headers: string, hashes: readonly string[]): string {
  let found = false;
  const next = headers.replace(
    /^(\s+Content-Security-Policy:\s*)(.+)$/im,
    (_line, lead: string, policy: string) => {
      const parts = policy.split(';').map((p) => p.trim());
      const updated = parts.map((part) => {
        const [name, ...values] = part.split(/\s+/);
        if (name !== 'script-src') return part;
        found = true;
        const merged = [...values, ...hashes.filter((h) => !values.includes(h))];
        return [name, ...merged].join(' ');
      });
      return `${lead}${updated.join('; ')}`;
    },
  );
  if (!found) throw new Error('No enforced Content-Security-Policy with a script-src in _headers.');
  return next;
}

function htmlFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return htmlFiles(path);
    return name.endsWith('.html') ? [path] : [];
  });
}

export function buildCsp(dist = 'dist'): { hashes: string[]; pages: number } {
  const files = htmlFiles(dist);
  const hashes = new Set<string>();
  const problems: string[] = [];
  for (const file of files) {
    const raw = readFileSync(file, 'utf8');
    const html = stripIslandStyle(raw);
    if (html !== raw) writeFileSync(file, html);
    for (const h of inlineScriptHashes(html)) hashes.add(h);
    for (const p of unsafeMarkup(html)) problems.push(`${file}: ${p}`);
  }
  if (problems.length > 0) {
    throw new Error(`The enforced CSP would block:\n  ${problems.join('\n  ')}`);
  }
  const sorted = [...hashes].sort();
  const headersPath = join(dist, '_headers');
  writeFileSync(headersPath, withScriptHashes(readFileSync(headersPath, 'utf8'), sorted));
  return { hashes: sorted, pages: files.length };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  try {
    const { hashes, pages } = buildCsp();
    console.log(`CSP: ${hashes.length} inline script hashes from ${pages} pages in dist/_headers.`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
