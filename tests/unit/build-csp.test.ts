import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  ASTRO_ISLAND_STYLE,
  inlineScriptHashes,
  stripIslandStyle,
  unsafeMarkup,
  withScriptHashes,
} from '../../scripts/build-csp.ts';

const sha = (body: string) =>
  `'sha256-${createHash('sha256').update(body, 'utf8').digest('base64')}'`;

describe('T-54 build-csp (NFR-04, SRS §6.2)', () => {
  it('hashes executable inline scripts only', () => {
    const html = [
      '<script>a()</script>',
      '<script type="module">b()</script>',
      '<script data-theme-script>c()</script>',
      '<script type="application/ld+json">{"x":1}</script>',
      '<script src="/x.js"></script>',
      '<script type="module" src="/y.js"></script>',
    ].join('\n');
    expect(inlineScriptHashes(html)).toEqual([sha('a()'), sha('b()'), sha('c()')]);
  });

  it('hashes the exact bytes, whitespace included', () => {
    expect(inlineScriptHashes('<script>\n  x()\n</script>')).toEqual([sha('\n  x()\n')]);
  });

  it("strips Astro's island style, which global.css carries instead", () => {
    const html = `<p>a</p>${ASTRO_ISLAND_STYLE}<p>b</p>${ASTRO_ISLAND_STYLE}`;
    expect(stripIslandStyle(html)).toBe('<p>a</p><p>b</p>');
    const css = readFileSync('src/styles/global.css', 'utf8').replace(/\s+/g, '');
    expect(css).toContain('astro-island,astro-slot,astro-static-slot{display:contents;}');
  });

  it('flags markup an enforced CSP would block', () => {
    expect(unsafeMarkup('<style>p{color:red}</style>')).toEqual(['an inline <style> element']);
    expect(unsafeMarkup('<p style="color:red">x</p>')).toEqual(['a style="" attribute']);
    expect(unsafeMarkup('<button onclick="go()">x</button>')).toEqual(['an inline on…="" handler']);
    expect(unsafeMarkup('<a href="javascript:void(0)">x</a>')).toEqual(['a javascript: URL']);
  });

  it('ignores look-alikes inside scripts and in ordinary attributes', () => {
    expect(unsafeMarkup('<script>el.style="x"; a.onclick="y"</script>')).toEqual([]);
    expect(
      unsafeMarkup('<div data-style="x" class="one"><a href="/javascript">j</a></div>'),
    ).toEqual([]);
  });

  it('adds hashes to script-src of the enforced policy, once, and touches nothing else', () => {
    const headers = [
      '/*',
      "  Content-Security-Policy: default-src 'self'; script-src 'self' 'sha256-A='; object-src 'none'",
      '  X-Frame-Options: DENY',
      '',
    ].join('\n');
    const out = withScriptHashes(headers, ["'sha256-A='", "'sha256-B='"]);
    expect(out).toBe(
      [
        '/*',
        "  Content-Security-Policy: default-src 'self'; script-src 'self' 'sha256-A=' 'sha256-B='; object-src 'none'",
        '  X-Frame-Options: DENY',
        '',
      ].join('\n'),
    );
  });

  it('fails when there is no enforced policy to extend', () => {
    expect(() =>
      withScriptHashes("/*\n  Content-Security-Policy-Report-Only: script-src 'self'\n", []),
    ).toThrow(/No enforced/);
  });
});
