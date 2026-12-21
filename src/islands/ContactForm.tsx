/**
 * T-45 / FR-09 / NFR-02: the contact form. Turnstile loads on the first focus
 * inside the form (explicit render). Errors sit next to each field, linked by
 * aria-describedby, and a live region announces the outcome. On success the
 * form is replaced by the reference ID. No email goes to the visitor (ADR-06).
 *
 * Rendered only in the browser (client:visible): without JS the email link in
 * the contact section is the way in. Without a Turnstile site key the form
 * fails closed and points to the email (AGENTS.md).
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import {
  submitContact,
  validateContact,
  type ContactFields,
  type ContactResult,
  type FieldErrors,
} from '../lib/contact-client.ts';
import { loadTurnstile } from '../lib/turnstile-loader.ts';
import './ContactForm.css';

interface Props {
  email: string;
  /** PUBLIC_TURNSTILE_SITE_KEY; empty when the build has none. */
  siteKey: string;
}

type Failure = Exclude<ContactResult, { ok: true } | { kind: 'invalid' }>;
type Status =
  { kind: 'idle' } | { kind: 'sending' } | { kind: 'sent'; referenceId: string } | Failure;

const FIELDS: { key: keyof ContactFields; label: string; autocomplete: string; max: number }[] = [
  { key: 'name', label: 'Name', autocomplete: 'name', max: 100 },
  { key: 'email', label: 'Email', autocomplete: 'email', max: 254 },
  { key: 'subject', label: 'Subject', autocomplete: 'off', max: 150 },
  { key: 'message', label: 'Message', autocomplete: 'off', max: 5000 },
];

const EMPTY: ContactFields = { name: '', email: '', subject: '', message: '' };

function retryText(seconds: number | undefined): string {
  if (seconds === undefined) return 'Please try again later.';
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  return `Please try again in about ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.`;
}

export default function ContactForm({ email, siteKey }: Props) {
  const [mounted, setMounted] = useState(false);
  const [values, setValues] = useState<ContactFields>(EMPTY);
  const [company, setCompany] = useState('');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [status, setStatus] = useState<Status>({ kind: 'idle' });
  const [token, setToken] = useState('');
  const [botCheck, setBotCheck] = useState<'off' | 'loading' | 'ready' | 'failed'>('off');
  const widget = useRef<HTMLDivElement>(null);
  const widgetId = useRef<string | undefined>(undefined);
  const form = useRef<HTMLFormElement>(null);
  const done = useRef<HTMLHeadingElement>(null);

  // Send pressed before the bot check finished: send as soon as the token arrives.
  const sendWhenReady = useRef(false);
  const submitNow = useRef<() => void>(() => undefined);

  useEffect(() => setMounted(true), []);

  useEffect(() => {
    if (status.kind === 'sent') done.current?.focus();
  }, [status.kind]);

  useEffect(() => {
    if (token !== '' && sendWhenReady.current) {
      sendWhenReady.current = false;
      submitNow.current();
    }
  }, [token]);

  if (!mounted) return <div class="contact-form-pending" />;

  if (siteKey === '') {
    return (
      <div class="contact-form" data-contact-form>
        <p class="form-notice" data-state="unavailable">
          <span class="label">Not in service.</span> The form isn't available right now. Please
          email <a href={`mailto:${email}`}>{email}</a>.
        </p>
      </div>
    );
  }

  const startBotCheck = (retry = false) => {
    if (!widget.current || (botCheck !== 'off' && !(retry && botCheck === 'failed'))) return;
    setBotCheck('loading');
    const el = widget.current;
    loadTurnstile()
      .then((api) => {
        widgetId.current = api.render(el, {
          sitekey: siteKey,
          theme: 'auto',
          size: 'flexible',
          callback: (t) => setToken(t),
          'expired-callback': () => setToken(''),
          'error-callback': () => {
            setToken('');
            setBotCheck('failed');
          },
        });
        setBotCheck('ready');
      })
      .catch(() => setBotCheck('failed'));
  };

  const resetBotCheck = () => {
    setToken('');
    window.turnstile?.reset(widgetId.current);
  };

  const focusFirstError = (errs: FieldErrors) => {
    const first = FIELDS.find((f) => errs[f.key]);
    if (first) form.current?.querySelector<HTMLElement>(`#contact-${first.key}`)?.focus();
  };

  const onSubmit = async (e: Event) => {
    e.preventDefault();
    if (status.kind === 'sending') return;
    const errs = validateContact(values);
    setErrors(errs);
    if (Object.keys(errs).length > 0) {
      setStatus({ kind: 'idle' });
      focusFirstError(errs);
      return;
    }
    if (token === '') {
      sendWhenReady.current = true;
      startBotCheck(true);
      setStatus({ kind: 'idle' });
      return;
    }
    if (!navigator.onLine) {
      setStatus({ ok: false, kind: 'offline' });
      return;
    }
    setStatus({ kind: 'sending' });
    const result = await submitContact({ ...values, company, turnstileToken: token });
    if (result.ok) {
      setStatus({ kind: 'sent', referenceId: result.referenceId });
      return;
    }
    // A token is single-use: get a fresh one for the next attempt.
    resetBotCheck();
    if (result.kind === 'invalid') {
      const fieldErrs: FieldErrors = {};
      for (const f of FIELDS) {
        const msg = result.fields[f.key];
        if (msg) fieldErrs[f.key] = `${msg}.`.replace(/\.\.$/, '.');
      }
      setErrors(fieldErrs);
      setStatus({ kind: 'idle' });
      focusFirstError(fieldErrs);
      return;
    }
    setStatus(result);
  };

  submitNow.current = () => void onSubmit(new Event('submit'));

  if (status.kind === 'sent') {
    return (
      <div class="contact-form" data-contact-form>
        <div class="form-sent" role="status">
          <h3 ref={done} tabIndex={-1}>
            Message sent
          </h3>
          <p>
            <span class="label ok">Running.</span> Your message is on its way. Keep this reference
            if you follow up:
          </p>
          <p class="reference" data-reference-id>
            {status.referenceId}
          </p>
          <p class="hint">
            No confirmation email is sent. The reply will come to the address you gave.
          </p>
        </div>
      </div>
    );
  }

  const sending = status.kind === 'sending';
  const needsToken = token === '' && botCheck !== 'off';

  return (
    <div class="contact-form" data-contact-form>
      <form
        ref={form}
        noValidate
        onSubmit={onSubmit}
        onFocusIn={() => startBotCheck()}
        aria-labelledby="contact-form-title"
      >
        <h3 id="contact-form-title">Send a message</h3>
        {FIELDS.map((f) => {
          const id = `contact-${f.key}`;
          const err = errors[f.key];
          const common = {
            id,
            name: f.key,
            value: values[f.key],
            maxLength: f.max,
            autocomplete: f.autocomplete,
            'aria-invalid': err ? true : undefined,
            'aria-describedby': err ? `${id}-error` : undefined,
            onInput: (e: Event) => {
              const v = (e.currentTarget as HTMLInputElement | HTMLTextAreaElement).value;
              setValues((prev) => ({ ...prev, [f.key]: v }));
              if (err) setErrors((prev) => ({ ...prev, [f.key]: undefined }));
            },
          };
          return (
            <div class="field" key={f.key}>
              <label for={id}>{f.label}</label>
              {f.key === 'message' ? (
                <textarea rows={6} {...common} />
              ) : (
                <input type={f.key === 'email' ? 'email' : 'text'} {...common} />
              )}
              {err && (
                <p class="field-error" id={`${id}-error`}>
                  {err}
                </p>
              )}
            </div>
          );
        })}

        {/* Honeypot: hidden from people and assistive tech; bots fill it. */}
        <div class="hp" aria-hidden="true">
          <label for="contact-company">Company</label>
          <input
            id="contact-company"
            name="company"
            tabIndex={-1}
            autocomplete="off"
            value={company}
            onInput={(e) => setCompany(e.currentTarget.value)}
          />
        </div>

        <div class="bot-check" ref={widget} data-bot-check />

        <div class="actions">
          <button type="submit" class="btn btn-primary" disabled={sending}>
            {sending ? 'Sending…' : 'Send message'}
          </button>
          <p class="hint">
            Your message is emailed to me and not stored. <a href="/privacy">Privacy</a>
          </p>
        </div>

        <div class="form-status" role="status" aria-live="polite">
          {sending && <p>Sending your message…</p>}
          {status.kind === 'idle' &&
            Object.keys(errors).some((k) => errors[k as keyof FieldErrors]) && (
              <p>Please fix the highlighted fields.</p>
            )}
          {status.kind === 'idle' &&
            needsToken &&
            botCheck !== 'failed' &&
            Object.keys(errors).length === 0 && <p>Complete the bot check above, then send.</p>}
        </div>

        {(botCheck === 'failed' || ('ok' in status && !status.ok)) && (
          <div class="form-notice" role="alert" data-state={'kind' in status ? status.kind : 'bot'}>
            <p>
              {status.kind === 'rate-limited' ? (
                <>
                  <span class="label warn">Delayed.</span> Too many messages from this connection.{' '}
                  {retryText('retryAfter' in status ? status.retryAfter : undefined)}
                </>
              ) : status.kind === 'offline' ? (
                <>
                  <span class="label bad">Not in service.</span> You seem to be offline. Your text
                  is still here; send again when you're connected.
                </>
              ) : status.kind === 'bot' || botCheck === 'failed' ? (
                <>
                  <span class="label bad">Not in service.</span> The bot check didn't go through.
                  Try again, or email instead.
                </>
              ) : (
                <>
                  <span class="label bad">Not in service.</span> The message couldn't be sent. Your
                  text is still here.
                </>
              )}
            </p>
            <p>
              You can always email <a href={`mailto:${email}`}>{email}</a>.
            </p>
          </div>
        )}
      </form>
    </div>
  );
}
