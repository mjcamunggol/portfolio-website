# 04 — Roadmap and Implementation Breakdown

**Status:** Draft · **Date:** 2026-12-20
**Related:** [01-prd.md](01-prd.md) · [02-srs.md](02-srs.md) · [03-architecture.md](03-architecture.md) · [../AGENTS.md](../AGENTS.md)

Working mode: solo owner plus AI agents. Each task is small enough for one PR. The v1 site stays live, deployed from the current Pages setup, until **M6 cutover**. v2 is built on the branch `v2` in this repo and merges into `main` at cutover.

---

## Milestones

| M | Goal | Exit criteria |
|---|---|---|
| M0 | Decisions verified, scaffold builds | Astro builds an empty page in CI. Pages and KV setup is confirmed. |
| M1 | Content and schema | `portfolio.json` v2 validates. The facts-preserved test passes. Media is migrated. |
| M2 | Function kit and APIs | Chat, contact and Studio APIs pass their function tests locally under `wrangler pages dev`. |
| M3 | Pages wired to data, unstyled | Every route renders real content from data with semantic HTML only. Redirects work. |
| M4 | **Design handoff → styled UI** | The `/design-stack` output is applied. Islands are connected to the APIs. |
| M5 | Quality gates | Lighthouse ≥ 90, axe clean, e2e green, resume PDFs generated. |
| M6 | Cutover | v2 is live on mjcamunggol.com, legacy URLs are verified, v1 files are removed. |
| M7 | v2.1 / v2.2 | Studio media upload, deploy status, streaming chat. |

## Task breakdown

`Deps` lists blocking tasks. `Refs` points to SRS/architecture IDs.

### M0: Foundation
| ID | Task | Deps | Refs |
|---|---|---|---|
| T-00 | **Find out how the Cloudflare Pages project is set up today** (Git-connected or Direct Upload) and whether `wrangler pages deploy` works against it. If it is Git-connected and can't switch, plan a new project `mjcamunggol-v2` and move the custom domain at M6. Record the result in an ADR-04 note. **Done 2026-12-20:** Git-connected, wrangler deploys allowed, project kept (see the ADR-04 note in architecture). | — | ADR-04, RISK-01 |
| T-01 | Create branch `v2`. Scaffold Astro 7 (static) + TypeScript strict + Preact + ESLint + Prettier + Vitest + Playwright at the repo root. Move the v1 files into `legacy/` (temporarily; they are needed for migration). **Done 2026-12-20.** | — | ADR-01, ADR-02 |
| T-02 | Add `wrangler.toml` (`pages_build_output_dir = "dist"`, `compatibility_date`, `nodejs_compat` off, KV binding `RATE_LIMIT`). Create the KV namespace on the free plan (production plus preview). **File done 2026-12-21** (at T-50): `wrangler.toml` with the `RATE_LIMIT` binding. **Owner still to do:** create the two namespaces (`npx wrangler kv namespace create RATE_LIMIT`, then with `--preview`) and replace the placeholder ids; confirm the Pages project `name`. | T-00 | ADR-05 |
| T-03 | CI skeleton `.github/workflows/ci.yml` with the verify and build jobs. The deploy job deploys to a **preview** branch only. **Done 2026-12-21** (with T-55): see T-55. Not yet run on GitHub: it first runs when `v2` is pushed and a pull request is opened. | T-01, T-00 | §5.6 |
| T-04 | Generate the new secrets (`SESSION_SECRET`, `RATE_LIMIT_SALT`), the GitHub fine-grained PAT, the Turnstile widget and the Web Analytics site. Enter them in CF (Preview and Production) and GitHub secrets. **The owner does this by hand; no agent handles secret values.** | T-00 | SRS §7 |

### M1: Content and schema
| ID | Task | Deps | Refs |
|---|---|---|---|
| T-10 | `shared/schema.ts`: v2 Zod schema, exported types, refinements (unique ids and slugs, ≥ 1 audience, URL formats) **Done 2026-12-20.** | T-01 | SRS §3 |
| T-11 | `scripts/migrate-v1.ts`: `legacy/data/portfolio-data.json` → `src/content/portfolio.json`, using the mapping in SRS §3 (audience defaults, field renames, idBadge dropped) **Done 2026-12-20.** | T-10 | SRS §3 |
| T-12 | Migrate media: `pictures/`, `techstack/` → `public/media/`; `certificate/` → `public/certificates/`. Normalize file names to kebab-case without spaces, and rewrite the paths in the JSON. Produce a report of unused files (`docs/media-report.md`; files are copied, `legacy/` stays until T-63) **Done 2026-12-20.** | T-11 | PRD §5 |
| T-13 | `scripts/check-data.ts` (schema + media exists + unique `order`), run as `npm run check:data` **Done 2026-12-20.** | T-10, T-12 | FR-17 |
| T-14 | `scripts/check-facts.ts` plus `scripts/migration-allowlist.json`: the facts-preserved comparison between v1 and v2, run as `npm run check:facts` **Done 2026-12-20.** | T-11 | FR-17, T-TEST-03 |
| T-15 | **Owner review:** confirm the audience tags on each project, skill and experience entry, and confirm the certification categories. **Approved 2026-12-20:** the owner accepted the migration defaults unchanged. | T-11 | FR-03 |
| T-16 | Astro content config (`src/content.config.ts`) loading `portfolio.json` with the shared schema; `src/lib/content.ts` getters; `src/lib/resume.ts`, a pure selection function, with unit tests **Done 2026-12-20.** | T-10 | §3 modules |

### M2: Function kit and APIs
| ID | Task | Deps | Refs |
|---|---|---|---|
| T-20 | `functions/_lib/http.ts`: envelope, `ApiError` codes from SRS §4.1, request ID, method guard **Done 2026-12-20.** | T-01 | SRS §4.1 |
| T-21 | `functions/_lib/env.ts` (typed env, fails closed) and `origin.ts` (allowlist) **Done 2026-12-20.** Preview origins stay refused until `PAGES_PROJECT_HOST` is set to the confirmed project host. | T-20 | SRS §6.1, FM-07 |
| T-22 | `functions/_lib/crypto.ts` (sha256, constant-time compare, HMAC, IP hash) and `ratelimit.ts` (KV fixed window, plus a fail-open or fail-closed policy per call) **Done 2026-12-20** (tested against an in-memory KV; the real binding waits on T-02). | T-20, T-02 | ADR-05, SRS §6.6 |
| T-23 | `functions/_lib/session.ts`: issue and verify the token, parse the cookie, build the `Set-Cookie` header **Done 2026-12-20.** | T-22 | API-03 to API-05 |
| T-24 | `POST/GET/DELETE /api/studio/session` **Done 2026-12-20** (tested with an in-memory KV; the real binding and secrets wait on T-02 and T-04). | T-23 | API-03 to API-05 |
| T-25 | `functions/_lib/github.ts` (get and put contents, map sha conflicts to `CONFLICT`) and `GET/PUT /api/studio/content` **Done 2026-12-20** (GitHub mocked in tests; the real PAT waits on T-04). | T-24, T-10 | API-06, API-07 |
| T-26 | `scripts/build-chat-context.ts` → `functions/_generated/chat-context.json`; `functions/_lib/gemini.ts`; `POST /api/chat` (system prompt, history cap, rate limits) **Done 2026-12-20** (Gemini mocked in tests; not yet called with the real key). | T-22, T-16 | API-01, ADR-11 |
| T-27 | `functions/_lib/turnstile.ts`, `gmail.ts` (port the v1 OAuth refresh and MIME build, hardened against CRLF injection); `POST /api/contact` without the visitor confirmation email **Done 2026-12-20** (Turnstile and Gmail mocked in tests; not yet run with real secrets). | T-22 | API-02, ADR-06 |
| T-28 | `functions/project.ts` legacy redirect (API-09) and `public/_redirects` with the full SRS §5 table **Done 2026-12-21** (unit-tested; the Pages runtime is not exercised until e2e moves to `wrangler pages dev` at T-50). | T-16 | FR-13 |
| T-29 | `public/_headers` with the CSP and security headers from SRS §6.2. Start in `Report-Only` mode during M3 and M4. **Done 2026-12-21** (Report-Only, no report endpoint, so violations show only in the browser console; the theme script hash is added at T-30; headers not yet checked on a real Pages deploy). | T-01 | NFR-04 |

### M3: Pages wired to data (unstyled, semantic)
| ID | Task | Deps | Refs |
|---|---|---|---|
| T-30 | Base layout: `<head>` SEO component (title, description, canonical, OG, JSON-LD), inline theme script, analytics beacon (public pages only) **Done 2026-12-21** (theme script hash in the CSP; beacon only renders when `PUBLIC_CF_ANALYTICS_TOKEN` is set, so it is untested against Cloudflare). | T-16 | FR-14, FR-15, FR-12 |
| T-31 | `/`: every section from data, with semantic landmarks and headings **Done 2026-12-21** (unstyled; e2e checks every section with JS off; the contact form joins at T-45). | T-30 | FR-01 to FR-03, FR-06 |
| T-32 | `/projects` (index, works without JS) and `/projects/[slug]` (`getStaticPaths`, prev/next) **Done 2026-12-21** (unstyled; e2e checks every project page with JS off; filters come with the T-43 island). | T-30 | FR-04, FR-05 |
| T-33 | `/resume` and `/resume/va`, using `resume.ts`, with print CSS for ≤ 2 pages **Done 2026-12-21** (e2e prints each variant to PDF on A4 and Letter and checks ≤ 2 pages; the PDF download link comes with T-53; print CSS is inlined by Astro, a CSP style-src item for T-54). | T-30, T-16 | FR-07 |
| T-34 | `/privacy` (updated disclosures), `/404` **Done 2026-12-21** (policy text lives in `privacy.astro`, not `portfolio.json`; effective date 2026-12-21 for the owner to confirm; the links from both forms come with T-44 and T-45). | T-30 | FR-16, FR-18 |
| T-35 | `/studio` shell: `noindex` meta, excluded from the sitemap, disallowed in `robots.txt` **Done 2026-12-21** (`robots.txt` has the Disallow only; T-36 adds the Sitemap line; the island mounts at T-46). | T-30 | FR-10 |
| T-36 | `@astrojs/sitemap` (`/studio` filtered out) and `robots.txt` **Done 2026-12-21** (e2e checks the sitemap lists exactly the public pages and each serves a matching canonical). | T-30 | FR-15 |

### M4: UI/UX design handoff and integration
| ID | Task | Deps | Refs |
|---|---|---|---|
| T-40 | **Handoff checkpoint:** freeze the v2 schema (tag `schema-v2.0`), and export `src/lib/content.ts` return types as the component prop contract. Write `docs/design-handoff.md` with the screen and data list from the Sync note. **Done 2026-12-21** (no Sync note exists in `docs/`; the screen list was built from the routes and the SRS, for the owner to check). | T-16, T-31 to T-35 | — |
| T-41 | **Run `/design-stack`** with the handoff prompt. Output: design tokens, layout, components, motion rules, and the decision on WebGL/badge (ADR-09). **Done 2026-12-21:** the owner chose the "Railway timetable" direction; tokens, type, components, motion and copy lengths are in `DESIGN.md`, product truth in `PRODUCT.md`. WebGL was first decided as no; the owner then asked for one piece (2026-12-21), built at T-47. | T-40 | — |
| T-42 | Apply the design to static components (Astro, no JS), section by section **Done 2026-12-21** (tokens and global CSS in `src/styles/`, Archivo variable font self-hosted and preloaded; the only public JS is the header theme toggle, 320 B gzip, which the no-JS e2e checks now allow; scripts and stylesheets are emitted as files, never inlined, for T-54). | T-41 | NFR-01 |
| T-43 | Island: project filters (Preact, `client:visible`, synced with the URL) **Done 2026-12-21** (radio groups for line and category, `pushState` so Back works, unknown values mean "all"; ~12 KB gzip on `/projects`; `AUDIENCES` moved to the Zod-free `shared/audiences.ts` so islands don't bundle Zod; e2e covers filtering, shared links and the keyboard). | T-42 | FR-04 |
| T-44 | Island: chat widget (`client:idle`) wired to API-01. Loading, empty, error, rate-limited and offline states. Focus management. **Done 2026-12-21** (on every public page, not Studio; replies parsed into text nodes, links only for https and site paths; e2e mocks API-01 for every state; not yet run against the real Function, which waits on T-50's `wrangler pages dev`). | T-42, T-26 | FR-08 |
| T-45 | Island: contact form wired to API-02 with Turnstile (explicit render, lazy-loaded on focus). Field errors. Success state shows the reference ID. **Done 2026-12-21** (Turnstile loads on first focus; without `PUBLIC_TURNSTILE_SITE_KEY` the form fails closed and shows the email; e2e injects Cloudflare's public test site key and mocks Turnstile and API-02; not yet run against real Turnstile, Gmail or the Function, which waits on T-50 and T-60). | T-42, T-27 | FR-09 |
| T-46 | Island: Studio app. Login → load → section editors (profile, about, education, experience, stack, skills, projects with nested sections and media, certifications, resume) plus a raw JSON tab → client-side zod validation → save. Handles 409 (reload/merge) and 401 (re-login). **Done 2026-12-21:** editors are generated from `PortfolioSchema` (`src/lib/studio/schema-walk.ts`), so a schema change needs no editor change; the 409 panel offers "Load the latest version" or "Copy my version"; a 401 keeps the edits and asks for the passcode again. Tested against a mocked API only (`tests/e2e/studio.spec.ts`); the real Functions and GitHub path is still to run at T-50/T-60. The `client:load` island is about 31 KB gzip because it bundles Zod; `/studio` is not a public page. | T-42, T-24, T-25 | FR-10, FR-11 |
| T-47 | Optional: a WebGL island, **only if** T-41 calls for it. Lazy-loaded, with a static fallback, and it must fit within NFR-01. **Done 2026-12-21** (owner's request after T-41): the live route map on the home cover (`RouteMap.astro`, `src/islands/RouteMap.tsx`, `src/lib/route-map-gl.ts`); plain WebGL 1, about 4.2 KB gzip with the island, loaded at idle after the SVG draw-in; static SVG without JS or WebGL and with reduced motion. See DESIGN.md, WebGL. | T-41 | ADR-09 |
| T-48 | Content editorial pass: rewrite copy to the lengths the design sets, keeping facts. Produce a before/after list for owner sign-off (PRD §5). The facts test must stay green. **Done 2026-12-21:** 16 edits, signed off by the owner in chat, listed in `docs/t48-copy-edits.md`; `check:facts` green. The T-11 byte-for-byte migration test now allows exactly those fields to differ. | T-41, T-14 | PRD §5 |

### M5: Quality gates
| ID | Task | Deps | Refs |
|---|---|---|---|
| T-50 | Playwright e2e: smoke on all routes, no-JS content check, filters, chat (mocked API), contact (mocked), Studio flow (mocked GitHub) **Done 2026-12-21:** e2e now runs on `wrangler pages dev dist`, with a fresh local KV per run and only test bindings (`tests/fixtures/e2e-env.ts`): external secrets are bound empty, which overrides any local `.dev.vars`, so no run can reach Gemini, Gmail, Turnstile or GitHub. New `pages-runtime.spec.ts` covers every `_redirects` row, the `?slug=` Function, `_headers`, the API guards and fail-closed 503s, and a real Studio sign-in on local KV. 3 workers and 10 s expects, because the local runtime takes about 0.3 s per request. | T-43 to T-46 | T-TEST-04 |
| T-51 | axe-core in Playwright on every public route, in both themes **Done 2026-12-21:** `tests/e2e/a11y.spec.ts`, WCAG 2.2 AA tags, zero serious or critical on every route (home, project index, every visible project, both resumes, privacy, 404) in light and dark, plus the open chat dialog, the contact section and `/studio`. Axe runs once animations settle. | T-42 | NFR-02 |
| T-52 | Lighthouse CI (`lighthouserc.json`: mobile, assertions ≥ 0.9 in all categories, a JS budget of 50 KB on `/`) **Done 2026-12-21:** `npm run lhci` on `/`, `/projects/tindahan-pos` and `/resume` (T-TEST-08) (3 runs, median), plus LCP ≤ 2.5 s and CLS ≤ 0.1; reports stay in `.lighthouseci/` (no public upload). Local run: 1.0 in all four categories on all three, about 20 KB of script on `/`. The first run scored home performance 0.89: compiling the route map's shader blocked the main thread for 572 ms, so it now compiles in the background (`KHR_parallel_shader_compile`). CI stays the source of truth. | T-42 | NFR-01 |
| T-53 | `scripts/generate-resume-pdf.ts` in the e2e job, writing `dist/resume/*.pdf`, with a page-count check (≤ 2) **Done 2026-12-21:** `npm run resume:pdf` prints both variants (US Letter) from the built site and fails above 2 pages; both are 2 pages now. The resume page links its PDF (hidden in print), and e2e checks the link and that the runtime serves each PDF within 2 pages. **Still to wire:** the CI job (T-03 is not done) must run `build`, then `resume:pdf`, then `test:e2e`; locally the served-PDF test skips until `resume:pdf` has run. | T-33 | FR-07, ADR-08 |
| T-54 | Turn the CSP from `Report-Only` to enforcing, and fix any violations **Done 2026-12-21:** `public/_headers` sends `Content-Security-Policy` with exactly the SRS §6.2 directives. `npm run build` now ends with `scripts/build-csp.ts`, which adds the hashes of Astro's inline island loaders to `script-src` in `dist/_headers` (5 today) and fails on inline `<style>`, `style=""`, `on…=` handlers and `javascript:` URLs. Two violations fixed: Astro's inline `astro-island{display:contents}` style (moved to `global.css`, the inline copy stripped) and Zod's eval probe in Studio (`jitless`). e2e loads every route under the enforced policy and fails on any `securitypolicyviolation`. Not yet seen on a real Pages deploy (T-55). | T-29, T-42 to T-47 | NFR-04 |
| T-55 | Wire the CI deploy job to production behind every gate **Workflow done 2026-12-21:** jobs `verify` (typecheck, lint, format, check:data, check:facts, unit), `build` (artifact: `dist/` + `functions/_generated/`), `e2e` (resume PDFs, then Playwright on the Pages runtime), `lhci`, and `deploy`, which needs all of them. A same-repo pull request deploys to its preview branch; a push to `main` deploys production only when the repository variable `DEPLOY_PRODUCTION` is `'true'` (the owner sets it at T-61). The tested build has no `PUBLIC_*` keys (e2e expects none), so `deploy` rebuilds the same commit with the two public keys from repository variables and fails if either is missing. **Owner:** add the secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` and the variables `PUBLIC_TURNSTILE_SITE_KEY` and `PUBLIC_CF_ANALYTICS_TOKEN` (T-04), and replace the KV ids in `wrangler.toml` (T-02), or the deploy step fails. | T-50 to T-54 | NFR-10 |
| T-56 | Manual pass: keyboard-only walkthrough, a screen reader check (NVDA + Firefox), real-device mobile check | T-42 | NFR-02 |

### M6: Cutover
| ID | Task | Deps | Refs |
|---|---|---|---|
| T-60 | Deploy to a preview URL and run a live smoke test of chat, contact (real email) and Studio (a real commit on a throwaway change, then revert it) | T-55, T-04 | — |
| T-61 | Point production at v2: in the existing Pages project, turn off automatic production and preview Git deployments (Settings → Build → Branch control), then let CI deploy `main` with `wrangler pages deploy`. Secrets and the domain stay where they are. | T-60 | ADR-04 note |
| T-62 | Run the redirect test against production (every row of SRS §5) | T-61 | SM-08 |
| T-63 | Delete `legacy/` and the old root files (`index.html`, `script.js`, `shared-layout.js`, `style.css`, `project pages/`, the old `functions/api/*.js`, etc.). Merge `v2` into `main`. | T-62 | PRD non-goals |
| T-64 | Set up Studio's GitHub branch rule (if `main` is protected, allow the PAT to push, or use a bypass). Document the PAT rotation date. | T-61 | FM-06 |
| T-65 | Turn off GitHub Pages for the repo (Settings → Pages → Source: None) so the duplicate copy at `mjcamunggol.github.io/portfolio-website/` goes away | T-61 | ADR-04 note |

### M7: Later
T-70 Studio media upload (FR-19) · T-71 deploy-status API and UI (FR-20, API-08) · T-72 streaming chat with citations (FR-21).

## Dependency spine

```
T-00 ─► T-02 ─► T-22 ─► T-23 ─► T-24 ─► T-25 ─► T-46
T-01 ─► T-10 ─► T-11 ─► T-12 ─► T-13
          └──► T-16 ─► T-26, T-28, T-30 ─► T-31..T-35 ─► T-40 ─► T-41 ─► T-42 ─► T-43..T-48 ─► M5 ─► M6
```
Backend work (M2) runs in parallel with M3. Design (T-41) can start as soon as T-40 freezes the schema. It does not have to wait for M2.

## Test plan

| ID | Layer | Tool | Covers |
|---|---|---|---|
| T-TEST-01 | Schema | Vitest | Valid fixture passes. Each refinement rejects a crafted bad fixture: duplicate slug, missing audience, bad URL, unknown field. |
| T-TEST-02 | Pure lib | Vitest | `resume.ts` selection and ordering for both variants. `content.ts` filters. Building the chat context (size ≤ 24 KB). |
| T-TEST-03 | Migration | Vitest + `check-facts` | Facts preserved between v1 and v2. Allowlist entries need a reason. |
| T-TEST-04 | Functions | Vitest, calling `onRequest*` directly with a fake `context` (in-memory KV mock, `fetch` mocked through `vi.stubGlobal`) | Every row of the SRS §4.1 error table for each endpoint. Rate-limit windows. Session expiry and tampering. GitHub 409 mapped to CONFLICT. Contact honeypot and Turnstile failure. CRLF injection. Missing secret → 503. KV failure → fail closed (chat) or fail open (contact). |
| T-TEST-05 | E2E | Playwright against `wrangler pages dev dist` | Every route renders. Content is present with JS off. Filters. Chat, contact and Studio happy and error paths with mocked upstreams. Theme toggle without a flash. |
| T-TEST-06 | Redirects | Playwright request API | Every row of SRS §5 returns the expected status and `Location`. |
| T-TEST-07 | A11y | @axe-core/playwright | 0 serious or critical violations on all public routes, light and dark. |
| T-TEST-08 | Performance | @lhci/cli | ≥ 0.90 in every category on `/`, `/projects/tindahan-pos`, `/resume`. Resource budget. |
| T-TEST-09 | Resume | Playwright PDF | Both PDFs exist, each ≤ 2 pages, and contain `fullName` plus the variant headline. |

## Definition of Done

**Per task:** typecheck, lint and tests are green in CI. New logic has tests. Every ID in the task's Refs is satisfied. No secrets in the diff. Docs are updated if a contract changed.

**MVP (end of M6):**
- [ ] Every P0 FR passes its acceptance criteria (SRS §1)
- [ ] SM-01, SM-02, SM-03, SM-05 and SM-08 are met, with evidence from the CI run
- [ ] A Studio save → live round trip shown in production in ≤ 5 min (SM-04)
- [ ] The owner has signed off the content diff (T-48) and the audience tags (T-15)
- [ ] The Privacy page matches what is actually collected
- [ ] The v1 files are removed. The only trace of v1 is git history.
- [ ] $0 bill confirmed in the Cloudflare and GitHub billing pages (SM-06)

## Risks and open items

| ID | Risk / unknown | Impact | Mitigation / owner |
|---|---|---|---|
| RISK-01 | ~~The Pages project may be Git-connected and unable to switch to Direct Upload~~ **Closed at T-00.** It is Git-connected, but wrangler uploads are allowed. The remaining step is to pause Git builds at T-61. | — | Turn preview Git builds off before pushing `v2` |
| RISK-02 | ~~Repo visibility unknown~~ **Closed at T-00.** The repo is public, so Actions minutes are unlimited. | — | — |
| RISK-03 | Gemini free-tier limits and data-use terms | Chat availability and the Privacy text | Global cap of 300 per day. Disclose in `/privacy`. `GEMINI_MODEL` can be changed through config. |
| RISK-04 | KV free plan allows only 1k writes per day | Rate limiting under abuse | The budget in SRS §8, and fail-closed for chat (FM-04) |
| RISK-05 | `main` branch protection would block Studio commits | Studio saving | T-64 |
| RISK-06 | Audience tags and copy rewrites need the owner's judgment | Launch sign-off | T-15 and T-48 are explicit owner review gates |
