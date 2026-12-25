/**
 * T-30 / FR-14: the inline theme script, run in `<head>` before first paint so
 * there is no flash of the wrong theme. It sets `data-theme` ("light" or
 * "dark") and `color-scheme` on `<html>`: a saved override in localStorage
 * wins (the v1 key, so returning visitors keep their choice), otherwise the
 * system `prefers-color-scheme`. Nothing is stored here: only the toggle
 * writes the key. No cookies (FR-14).
 *
 * The CSP allows this script by hash (SRS §6.2), so the text must stay
 * byte-for-byte what `public/_headers` hashes. tests/unit/headers.test.ts
 * and tests/e2e/head.spec.ts fail if they drift: after editing the script,
 * replace the sha256 in `_headers` with `themeScriptHash()`.
 */
import { createHash } from 'node:crypto';

export const THEME_STORAGE_KEY = 'portfolio-theme';

export const THEME_SCRIPT =
  `(function(){var t=null;try{t=localStorage.getItem('${THEME_STORAGE_KEY}')}catch(e){}` +
  `if(t!=='light'&&t!=='dark'){t=matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'}` +
  `var r=document.documentElement;r.dataset.theme=t;r.style.colorScheme=t})();`;

/** The CSP source for the script, e.g. `'sha256-…'`. Build time only (node:crypto). */
export function themeScriptHash(): string {
  return `'sha256-${createHash('sha256').update(THEME_SCRIPT, 'utf8').digest('base64')}'`;
}
