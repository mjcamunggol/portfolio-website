/**
 * T-44 / FR-08 / NFR-02: the portfolio assistant. A launcher plus a labelled,
 * non-modal dialog. Opening moves focus to the question field; Escape or the
 * close button closes it and returns focus to the launcher. Replies render as
 * text (chat-markdown.ts), never as HTML. Every failure names the problem in
 * plain words and offers the email address (NFR-06). Nothing is stored.
 *
 * Rendered only in the browser (client:idle, empty at build time): without JS
 * there is no assistant, and the contact section is the fallback.
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import {
  historyForRequest,
  MAX_TURN_CHARS,
  sendChat,
  type ChatMessage,
  type ChatResult,
} from '../lib/chat-client.ts';
import { parseReply, type Inline } from '../lib/chat-markdown.ts';
import './ChatWidget.css';

interface Props {
  email: string;
}

type Failure = Exclude<ChatResult, { ok: true }>['kind'];

const SUGGESTIONS = [
  'What kind of projects has she built?',
  'Which tools and languages does she use?',
  'Is she available for remote work?',
];

function Inlines({ parts }: { parts: Inline[] }) {
  return (
    <>
      {parts.map((p, i) =>
        p.type === 'strong' ? (
          <strong key={i}>{p.text}</strong>
        ) : p.type === 'link' ? (
          <a
            key={i}
            href={p.href}
            {...(p.href.startsWith('https://') ? { rel: 'noopener noreferrer' } : {})}
          >
            {p.text}
          </a>
        ) : (
          p.text
        ),
      )}
    </>
  );
}

function Reply({ text }: { text: string }) {
  return (
    <>
      {parseReply(text).map((b, i) =>
        b.type === 'p' ? (
          <p key={i}>
            <Inlines parts={b.parts} />
          </p>
        ) : (
          <ul key={i}>
            {b.items.map((item, j) => (
              <li key={j}>
                <Inlines parts={item} />
              </li>
            ))}
          </ul>
        ),
      )}
    </>
  );
}

function retryText(seconds: number | undefined): string {
  if (seconds === undefined) return 'Please try again in a few minutes.';
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  return `Please try again in about ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.`;
}

export default function ChatWidget({ email }: Props) {
  const [mounted, setMounted] = useState(false);
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<{ kind: Failure; retryAfter?: number } | null>(null);
  const launcher = useRef<HTMLButtonElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const log = useRef<HTMLDivElement>(null);

  useEffect(() => setMounted(true), []);

  // Focus moves into the dialog when it opens, and back to the launcher when it
  // closes (after the render that un-hides the launcher).
  const returnFocus = useRef(false);
  useEffect(() => {
    if (open) field.current?.focus();
    else if (returnFocus.current) {
      returnFocus.current = false;
      launcher.current?.focus();
    }
  }, [open]);

  useEffect(() => {
    log.current?.scrollTo({ top: log.current.scrollHeight });
  }, [messages, pending, failure]);

  if (!mounted) return null;

  const close = () => {
    returnFocus.current = true;
    setOpen(false);
  };

  const ask = async (question: string) => {
    const content = question.trim().slice(0, MAX_TURN_CHARS);
    if (content === '' || pending) return;
    const next: ChatMessage[] = [...messages, { role: 'user', content }];
    setMessages(next);
    setDraft('');
    setFailure(null);
    if (!navigator.onLine) {
      setFailure({ kind: 'offline' });
      return;
    }
    setPending(true);
    const result = await sendChat(historyForRequest(next));
    setPending(false);
    if (result.ok) {
      setMessages([...next, { role: 'assistant', content: result.reply }]);
    } else {
      setFailure(result.kind === 'rate-limited' ? result : { kind: result.kind });
    }
    field.current?.focus();
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      void ask(draft);
    }
  };

  return (
    <div class="chat" data-chat>
      <button
        ref={launcher}
        type="button"
        class="chat-launcher"
        aria-expanded={open}
        aria-controls="chat-dialog"
        hidden={open}
        onClick={() => setOpen(true)}
      >
        <svg aria-hidden="true" viewBox="0 0 20 20" width="18" height="18">
          <path
            d="M3.5 4.5h13v8.5h-7l-3.5 3v-3H3.5z"
            fill="none"
            stroke="currentColor"
            stroke-width="1.5"
            stroke-linejoin="round"
          />
        </svg>
        Ask the assistant
      </button>

      {open && (
        <div
          id="chat-dialog"
          class="chat-dialog"
          role="dialog"
          aria-modal="false"
          aria-labelledby="chat-title"
          aria-describedby="chat-desc"
          onKeyDown={(e) => {
            if (e.key === 'Escape') close();
          }}
        >
          <header class="chat-head">
            <div>
              <h2 id="chat-title">Portfolio assistant</h2>
              <p id="chat-desc">Answers come only from this site's content. Nothing is saved.</p>
            </div>
            <button type="button" class="chat-close" onClick={close}>
              <svg aria-hidden="true" viewBox="0 0 16 16" width="16" height="16">
                <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" stroke-width="1.75" />
              </svg>
              <span class="visually-hidden">Close the assistant</span>
            </button>
          </header>

          <div class="chat-log" ref={log} role="log" aria-live="polite" aria-relevant="additions">
            {messages.length === 0 && (
              <div class="chat-empty">
                <p>Ask about projects, skills, experience or availability. Try:</p>
                <ul>
                  {SUGGESTIONS.map((s) => (
                    <li key={s}>
                      <button type="button" class="chat-suggestion" onClick={() => void ask(s)}>
                        {s}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {messages.map((m, i) => (
              <div key={i} class={`chat-msg chat-${m.role}`} data-role={m.role}>
                <span class="visually-hidden">
                  {m.role === 'user' ? 'You asked:' : 'Assistant:'}
                </span>
                {m.role === 'assistant' ? <Reply text={m.content} /> : <p>{m.content}</p>}
              </div>
            ))}
            {pending && (
              <p class="chat-state" data-state="loading">
                <span class="label">Arriving…</span> Looking through the portfolio.
              </p>
            )}
            {failure && (
              <div class="chat-state" data-state={failure.kind} role="alert">
                <p>
                  {failure.kind === 'rate-limited' ? (
                    <>
                      <span class="label">Delayed.</span> Too many questions for now.{' '}
                      {retryText(failure.retryAfter)}
                    </>
                  ) : failure.kind === 'offline' ? (
                    <>
                      <span class="label">Not in service.</span> You seem to be offline. Check your
                      connection and ask again.
                    </>
                  ) : (
                    <>
                      <span class="label">Not in service.</span> The assistant can't answer right
                      now.
                    </>
                  )}
                </p>
                <p>
                  You can also email <a href={`mailto:${email}`}>{email}</a> or use the{' '}
                  <a href="/#contact">contact form</a>.
                </p>
              </div>
            )}
          </div>

          <form
            class="chat-form"
            onSubmit={(e) => {
              e.preventDefault();
              void ask(draft);
            }}
          >
            <label for="chat-input" class="visually-hidden">
              Your question
            </label>
            <textarea
              id="chat-input"
              ref={field}
              rows={2}
              maxLength={MAX_TURN_CHARS}
              placeholder="Ask a question…"
              value={draft}
              onInput={(e) => setDraft(e.currentTarget.value)}
              onKeyDown={onKeyDown}
            />
            <button type="submit" class="btn btn-primary" disabled={pending || draft.trim() === ''}>
              Send
            </button>
          </form>
          <p class="chat-foot">
            Questions go to Google Gemini to write the answer. <a href="/privacy">Privacy</a>
          </p>
        </div>
      )}
    </div>
  );
}
