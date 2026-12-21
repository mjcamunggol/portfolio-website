/**
 * T-50: the Function bindings the e2e server runs with. Test values only,
 * never real secrets (AGENTS.md).
 *
 * Studio sign-in is fully local (KV is simulated), so it gets test values
 * and runs for real. Everything that would reach an outside service is set
 * to empty: `--binding` overrides a local `.dev.vars` (wrangler loads that
 * file whatever flags are passed), so those endpoints fail closed with 503
 * and a test run can never call Gemini, Gmail, Turnstile or GitHub.
 */
export const E2E_BINDINGS: Readonly<Record<string, string>> = {
  STUDIO_ACCESS_CODE: 'test-secret-studio-passcode',
  SESSION_SECRET: 'test-secret-session-key-0123456789abcdef',
  RATE_LIMIT_SALT: 'test-secret-rate-limit-salt-0123456789ab',
  GEMINI_API_KEY: '',
  TURNSTILE_SECRET_KEY: '',
  GMAIL_CLIENT_ID: '',
  GMAIL_CLIENT_SECRET: '',
  GMAIL_REFRESH_TOKEN: '',
  GITHUB_TOKEN: '',
};
