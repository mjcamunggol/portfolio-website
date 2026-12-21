/**
 * T-46 / FR-10 / FR-11: Studio. Sign in → load the latest committed content →
 * edit by section (or as raw JSON) → validate with the shared schema → save,
 * which commits to GitHub and triggers a deploy.
 *
 * - 409 CONFLICT: the file changed since loading. The owner's version is kept
 *   to copy back after loading the latest one.
 * - 401 UNAUTHORIZED: the session expired. Sign in again; edits stay in memory
 *   and the save is retried.
 *
 * client:load is justified: /studio is owner-only and noindex, and has nothing
 * to show without this island. Zod ships here (and only here) for validation.
 */
// Must stay first: it switches Zod to jitless before any schema is built (T-54).
import '../../lib/studio/zod-jitless.ts';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { formatIssues, PortfolioSchema, type Portfolio } from '../../../shared/schema.ts';
import { getAt, insertAt, moveAt, removeAt, setAt, type Path } from '../../lib/studio/path-edit.ts';
import { describe, type FieldNode } from '../../lib/studio/schema-walk.ts';
import { studioApi, type ApiFailure } from '../../lib/studio/studio-client.ts';
import { FieldEditor, humanize, type EditorApi, type Issues } from './FieldEditor.tsx';
import './studio.css';

type Phase = 'checking' | 'locked' | 'loading' | 'ready' | 'load-error';

type SaveState =
  | { kind: 'idle' }
  | { kind: 'saving' }
  | { kind: 'saved'; commitUrl: string }
  | { kind: 'invalid'; count: number }
  | { kind: 'conflict'; mine: string }
  | { kind: 'error'; message: string };

const ROOT = describe(PortfolioSchema);
const SECTIONS = ROOT.kind === 'object' ? ROOT.fields.filter((f) => f.key !== 'schemaVersion') : [];
const RAW = 'raw';

function failureText(f: ApiFailure): string {
  switch (f.code) {
    case 'NETWORK':
      return 'No connection. Check your internet and try again.';
    case 'RATE_LIMITED':
      return `Too many attempts. Try again in about ${Math.max(1, Math.ceil((f.retryAfter ?? 60) / 60))} minutes.`;
    case 'MISCONFIGURED':
      return 'Studio is not set up on the server (a secret or binding is missing).';
    case 'UPSTREAM_ERROR':
      return `GitHub did not respond as expected. ${f.message}`;
    case 'FORBIDDEN_ORIGIN':
      return 'This page is not on an allowed address for Studio.';
    default:
      return f.message;
  }
}

export default function StudioApp() {
  const [phase, setPhase] = useState<Phase>('checking');
  const [notice, setNotice] = useState('');
  const [content, setContent] = useState<Portfolio | null>(null);
  const [original, setOriginal] = useState('');
  const [sha, setSha] = useState('');
  const [tab, setTab] = useState<string>(SECTIONS[0]?.key ?? RAW);
  const [issues, setIssues] = useState<Issues>({});
  const [save, setSave] = useState<SaveState>({ kind: 'idle' });
  const [message, setMessage] = useState('');
  const [code, setCode] = useState('');
  const [loginError, setLoginError] = useState('');
  const [rawText, setRawText] = useState('');
  const [rawError, setRawError] = useState('');
  const retryAfterLogin = useRef(false);
  const codeField = useRef<HTMLInputElement>(null);
  const statusRef = useRef<HTMLDivElement>(null);

  const dirty = content !== null && JSON.stringify(content) !== original;

  // Warn before leaving with unsaved edits.
  useEffect(() => {
    const onBefore = (e: BeforeUnloadEvent) => {
      if (dirty) e.preventDefault();
    };
    window.addEventListener('beforeunload', onBefore);
    return () => window.removeEventListener('beforeunload', onBefore);
  }, [dirty]);

  const load = async () => {
    setPhase('loading');
    const res = await studioApi.load();
    if (res.ok) {
      setContent(res.data.content);
      setOriginal(JSON.stringify(res.data.content));
      setSha(res.data.sha);
      setIssues({});
      setPhase('ready');
      return true;
    }
    if (res.code === 'UNAUTHORIZED') {
      setPhase('locked');
      return false;
    }
    setNotice(failureText(res));
    setPhase('load-error');
    return false;
  };

  useEffect(() => {
    void (async () => {
      const res = await studioApi.session();
      if (res.ok) await load();
      else {
        if (res.code !== 'UNAUTHORIZED') setNotice(failureText(res));
        setPhase('locked');
      }
    })();
  }, []);

  useEffect(() => {
    if (phase === 'locked') codeField.current?.focus();
  }, [phase]);

  const api: EditorApi = useMemo(
    () => ({
      set: (path: Path, value: unknown) => setContent((c) => (c ? setAt(c, path, value) : c)),
      insert: (path: Path, item: unknown) => setContent((c) => (c ? insertAt(c, path, item) : c)),
      remove: (path: Path, i: number) => setContent((c) => (c ? removeAt(c, path, i) : c)),
      move: (path: Path, from: number, to: number) =>
        setContent((c) => (c ? moveAt(c, path, from, to) : c)),
      issues,
    }),
    [issues],
  );

  const doSave = async () => {
    if (!content) return;
    const parsed = PortfolioSchema.safeParse(content);
    if (!parsed.success) {
      const found = formatIssues(parsed.error);
      setIssues(found);
      setSave({ kind: 'invalid', count: Object.keys(found).length });
      statusRef.current?.focus();
      return;
    }
    setIssues({});
    setSave({ kind: 'saving' });
    const res = await studioApi.save(parsed.data, sha, message);
    if (res.ok) {
      setSha(res.data.newSha);
      setOriginal(JSON.stringify(content));
      setMessage('');
      setSave({ kind: 'saved', commitUrl: res.data.commitUrl });
    } else if (res.code === 'CONFLICT') {
      setSave({ kind: 'conflict', mine: JSON.stringify(content, null, 2) });
    } else if (res.code === 'UNAUTHORIZED') {
      retryAfterLogin.current = true;
      setNotice(
        'Your session expired. Sign in again: your edits are kept and the save will retry.',
      );
      setSave({ kind: 'idle' });
      setPhase('locked');
      return;
    } else if (res.code === 'VALIDATION_FAILED' && res.fields) {
      setIssues(res.fields);
      setSave({ kind: 'invalid', count: Object.keys(res.fields).length });
    } else {
      setSave({ kind: 'error', message: failureText(res) });
    }
    statusRef.current?.focus();
  };

  const login = async (e: Event) => {
    e.preventDefault();
    setLoginError('');
    const res = await studioApi.login(code);
    if (!res.ok) {
      setLoginError(
        res.code === 'INVALID_CREDENTIALS' ? 'That passcode is not right.' : failureText(res),
      );
      codeField.current?.focus();
      return;
    }
    setCode('');
    setNotice('');
    if (content && retryAfterLogin.current) {
      retryAfterLogin.current = false;
      setPhase('ready');
      await doSave();
    } else if (content) {
      setPhase('ready');
    } else {
      await load();
    }
  };

  const logout = async () => {
    if (dirty && !window.confirm('Sign out and discard unsaved edits?')) return;
    await studioApi.logout();
    setContent(null);
    setOriginal('');
    setSave({ kind: 'idle' });
    setPhase('locked');
  };

  const reloadLatest = async () => {
    const mine = save.kind === 'conflict' ? save.mine : '';
    if (await load()) {
      setSave({ kind: 'conflict', mine });
      setRawText(mine);
    }
  };

  const openTab = (key: string) => {
    if (key === RAW && content) {
      setRawText(JSON.stringify(content, null, 2));
      setRawError('');
    }
    setTab(key);
  };

  const applyRaw = () => {
    try {
      setContent(JSON.parse(rawText) as Portfolio);
      setRawError('');
      setSave({ kind: 'idle' });
    } catch (err) {
      setRawError(`Not valid JSON: ${err instanceof Error ? err.message : 'parse error'}`);
    }
  };

  const issueTabs = useMemo(
    () => new Set(Object.keys(issues).map((k) => k.split('.')[0] ?? '')),
    [issues],
  );

  if (phase === 'checking' || phase === 'loading') {
    return (
      <p class="st-wait" role="status">
        {phase === 'checking'
          ? 'Checking your session…'
          : 'Loading the latest content from GitHub…'}
      </p>
    );
  }

  if (phase === 'locked') {
    return (
      <form class="st-login" onSubmit={login}>
        <h2>Sign in</h2>
        {notice && <p class="st-note">{notice}</p>}
        <label for="studio-code">Passcode</label>
        <input
          id="studio-code"
          ref={codeField}
          type="password"
          autocomplete="current-password"
          value={code}
          onInput={(e) => setCode(e.currentTarget.value)}
          aria-invalid={loginError ? true : undefined}
          aria-describedby={loginError ? 'studio-code-error' : undefined}
          required
        />
        {loginError && (
          <p class="st-issue" id="studio-code-error" role="alert">
            {loginError}
          </p>
        )}
        <button type="submit" class="btn btn-primary">
          Sign in
        </button>
      </form>
    );
  }

  if (phase === 'load-error' || !content) {
    return (
      <div class="st-login" role="alert">
        <h2>Content could not load</h2>
        <p>{notice}</p>
        <button type="button" class="btn" onClick={() => void load()}>
          Try again
        </button>
      </div>
    );
  }

  const section = SECTIONS.find((s) => s.key === tab);

  return (
    <div class="st-app">
      <div class="st-bar">
        <p class="st-state">
          {dirty ? 'Unsaved changes' : 'No unsaved changes'} · editing{' '}
          <code>src/content/portfolio.json</code>
        </p>
        <button type="button" class="st-link" onClick={() => void logout()}>
          Sign out
        </button>
      </div>

      <div class="st-tabs" role="tablist" aria-label="Sections">
        {[...SECTIONS.map((s) => s.key), RAW].map((key) => (
          <button
            key={key}
            type="button"
            role="tab"
            id={`tab-${key}`}
            aria-selected={tab === key}
            aria-controls="st-panel"
            tabIndex={tab === key ? 0 : -1}
            class={issueTabs.has(key) ? 'has-issue' : undefined}
            onClick={() => openTab(key)}
            onKeyDown={(e) => {
              const keys = [...SECTIONS.map((s) => s.key), RAW];
              const i = keys.indexOf(key);
              const next =
                e.key === 'ArrowRight'
                  ? keys[(i + 1) % keys.length]
                  : e.key === 'ArrowLeft'
                    ? keys[(i - 1 + keys.length) % keys.length]
                    : undefined;
              if (next) {
                e.preventDefault();
                openTab(next);
                document.getElementById(`tab-${next}`)?.focus();
              }
            }}
          >
            {key === RAW ? 'Raw JSON' : humanize(key)}
          </button>
        ))}
      </div>

      <div id="st-panel" role="tabpanel" aria-labelledby={`tab-${tab}`} class="st-panel">
        {tab === RAW ? (
          <div class="st-field">
            <label for="st-raw">Whole document (JSON)</label>
            <textarea
              id="st-raw"
              class="st-code"
              rows={24}
              spellcheck={false}
              value={rawText}
              onInput={(e) => setRawText(e.currentTarget.value)}
            />
            {rawError && <p class="st-issue">{rawError}</p>}
            <div class="st-actions">
              <button type="button" class="btn" onClick={applyRaw}>
                Apply to the editor
              </button>
            </div>
          </div>
        ) : (
          section && (
            <FieldEditor
              node={section.node as FieldNode}
              value={getAt(content, [section.key])}
              path={[section.key]}
              label={humanize(section.key)}
              fieldKey={section.key}
              api={api}
            />
          )
        )}
      </div>

      <div class="st-save">
        <div class="st-field st-message">
          <label for="st-message">What changed? (commit message, optional)</label>
          <input
            id="st-message"
            maxLength={72}
            placeholder="update portfolio content"
            value={message}
            onInput={(e) => setMessage(e.currentTarget.value)}
          />
        </div>
        <button
          type="button"
          class="btn btn-primary"
          disabled={save.kind === 'saving' || !dirty}
          onClick={() => void doSave()}
        >
          {save.kind === 'saving' ? 'Saving…' : 'Validate and save'}
        </button>
      </div>

      <div class="st-status" ref={statusRef} tabIndex={-1} role="status" aria-live="polite">
        {save.kind === 'saved' && (
          <p class="st-ok">
            Saved and committed. The site redeploys in a few minutes.{' '}
            <a href={save.commitUrl} rel="noopener noreferrer">
              View the commit
            </a>
          </p>
        )}
        {save.kind === 'invalid' && (
          <div class="st-bad">
            <p>
              {save.count} {save.count === 1 ? 'field needs' : 'fields need'} a fix before saving:
            </p>
            <ul>
              {Object.entries(issues).map(([at, msg]) => (
                <li key={at}>
                  <button
                    type="button"
                    class="st-link"
                    onClick={() => {
                      const first = at.split('.')[0] ?? '';
                      openTab(SECTIONS.some((s) => s.key === first) ? first : RAW);
                    }}
                  >
                    {at}
                  </button>
                  : {msg}
                </li>
              ))}
            </ul>
          </div>
        )}
        {save.kind === 'conflict' && (
          <div class="st-bad">
            <p>
              The content changed on GitHub after you loaded it (another tab, or an edit in the
              repo). Load the latest version, then re-apply your edits. Your version is below and in
              the Raw JSON tab after reloading.
            </p>
            <div class="st-actions">
              <button type="button" class="btn btn-primary" onClick={() => void reloadLatest()}>
                Load the latest version
              </button>
              <button
                type="button"
                class="btn"
                onClick={() => void navigator.clipboard?.writeText(save.mine)}
              >
                Copy my version
              </button>
            </div>
            <label for="st-mine">Your version (JSON)</label>
            <textarea id="st-mine" class="st-code" rows={8} readOnly value={save.mine} />
          </div>
        )}
        {save.kind === 'error' && <p class="st-bad">{save.message}</p>}
      </div>
    </div>
  );
}
