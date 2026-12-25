/**
 * T-46 / FR-11: one editor for any part of the content, driven by the shared
 * schema (schema-walk.ts). Objects become fieldsets, lists get add / move /
 * remove, optional fields can be added or removed, and validation messages
 * sit next to the field they belong to.
 */
import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { pathKey, type Path } from '../../lib/studio/path-edit.ts';
import { defaultFor, type FieldNode } from '../../lib/studio/schema-walk.ts';

export type Issues = Record<string, string>;

/** Items just made with "Add": they open on first render so they can be filled in. */
const FRESH = new WeakSet<object>();

/**
 * A list item as <details>. Uncontrolled, so the owner's own open/close is
 * never undone by a re-render; it opens itself when new or when it has an issue.
 */
function ItemDetails(props: { fresh: boolean; hasIssue: boolean; children: ComponentChildren }) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (props.fresh && ref.current) ref.current.open = true;
  }, []);
  useEffect(() => {
    if (props.hasIssue && ref.current) ref.current.open = true;
  }, [props.hasIssue]);
  return (
    <details class="st-item" ref={ref}>
      {props.children}
    </details>
  );
}

export interface EditorApi {
  set(path: Path, value: unknown): void;
  insert(path: Path, item: unknown): void;
  remove(path: Path, index: number): void;
  move(path: Path, from: number, to: number): void;
  issues: Issues;
}

const WORDS: Record<string, string> = {
  id: 'ID',
  ctas: 'Buttons',
  cta: 'Button',
  pdfUrl: 'PDF URL',
  thumbUrl: 'Thumbnail URL',
  verifyUrl: 'Verify URL',
  viberQr: 'Viber QR code',
  heroMedia: 'Hero media',
  href: 'Link',
  src: 'File',
  alt: 'Alt text',
  github: 'GitHub',
  linkedin: 'LinkedIn',
  issuedOn: 'Issued on (YYYY-MM-DD)',
  lastUpdated: 'Last updated (set on save)',
  schemaVersion: 'Schema version',
};

/** Fields whose text is long enough for a textarea. */
const LONG = new Set([
  'paragraphs',
  'overview',
  'body',
  'summary',
  'resumeSummary',
  'bullets',
  'details',
  'currentlyExploring',
  'subtitle',
]);

export function humanize(key: string): string {
  if (WORDS[key]) return WORDS[key];
  const words = key.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

const singular = (label: string) =>
  label.endsWith('ies')
    ? `${label.slice(0, -3)}y`
    : label.endsWith('s') && !label.endsWith('ss')
      ? label.slice(0, -1)
      : label;

const ITEM_LABEL_KEYS = ['title', 'role', 'degree', 'category', 'label', 'heading', 'value', 'alt'];

function itemLabel(item: unknown, index: number, fallback: string): string {
  if (typeof item === 'object' && item !== null) {
    for (const k of ITEM_LABEL_KEYS) {
      const v = (item as Record<string, unknown>)[k];
      if (typeof v === 'string' && v.trim() !== '') return v;
    }
  }
  return `${fallback} ${index + 1}`;
}

const fieldId = (path: Path) => `f-${pathKey(path).replace(/[^a-zA-Z0-9-]/g, '-')}`;

function IssueText({ path, issues }: { path: Path; issues: Issues }) {
  const msg = issues[pathKey(path)];
  return msg ? (
    <p class="st-issue" id={`${fieldId(path)}-issue`}>
      {msg}
    </p>
  ) : null;
}

interface Props {
  node: FieldNode;
  value: unknown;
  path: Path;
  label: string;
  fieldKey: string;
  api: EditorApi;
  /** Optional field: show a remove control. */
  onRemove?: (() => void) | undefined;
}

function JsonField({ value, path, label, api }: Props) {
  const [text, setText] = useState(JSON.stringify(value, null, 2));
  const [error, setError] = useState('');
  const id = fieldId(path);
  return (
    <div class="st-field">
      <label for={id}>{label} (JSON)</label>
      <textarea
        id={id}
        class="st-code"
        rows={6}
        value={text}
        onInput={(e) => setText(e.currentTarget.value)}
        onBlur={() => {
          try {
            api.set(path, JSON.parse(text));
            setError('');
          } catch {
            setError('Not valid JSON. Fix it and leave the field again.');
          }
        }}
      />
      {error && <p class="st-issue">{error}</p>}
      <IssueText path={path} issues={api.issues} />
    </div>
  );
}

export function FieldEditor(props: Props) {
  const { node, value, path, label, fieldKey, api, onRemove } = props;
  const key = pathKey(path);
  const id = fieldId(path);
  const issue = api.issues[key];
  const described = issue ? { 'aria-invalid': true, 'aria-describedby': `${id}-issue` } : {};
  const removeButton = onRemove && (
    <button type="button" class="st-link" onClick={onRemove}>
      Remove {label.toLowerCase()}
    </button>
  );

  switch (node.kind) {
    case 'object': {
      const obj = (typeof value === 'object' && value !== null ? value : {}) as Record<
        string,
        unknown
      >;
      return (
        <fieldset class="st-group">
          <legend>{label}</legend>
          <IssueText path={path} issues={api.issues} />
          {node.fields.map((f) => {
            const childPath = [...path, f.key];
            const childLabel = humanize(f.key);
            const present = f.key in obj && obj[f.key] !== undefined;
            if (f.optional && !present) {
              return (
                <div class="st-field st-absent" key={f.key}>
                  <span>{childLabel}</span>
                  <button
                    type="button"
                    class="st-link"
                    onClick={() => api.set(childPath, defaultFor(f.node))}
                  >
                    Add {childLabel.toLowerCase()}
                  </button>
                </div>
              );
            }
            return (
              <FieldEditor
                key={f.key}
                node={f.node}
                value={obj[f.key]}
                path={childPath}
                label={childLabel}
                fieldKey={f.key}
                api={api}
                onRemove={f.optional ? () => api.set(childPath, undefined) : undefined}
              />
            );
          })}
          {removeButton}
        </fieldset>
      );
    }

    case 'array': {
      const list = Array.isArray(value) ? value : [];
      const el = node.element;

      // A list of fixed choices (audiences): one checkbox per option.
      if (el.kind === 'enum') {
        return (
          <fieldset class="st-group st-inline" {...described}>
            <legend>{label}</legend>
            {el.options.map((opt) => (
              <label class="st-check" key={opt}>
                <input
                  type="checkbox"
                  checked={list.includes(opt)}
                  onChange={(e) =>
                    api.set(
                      path,
                      e.currentTarget.checked
                        ? el.options.filter((o) => o === opt || list.includes(o))
                        : list.filter((v) => v !== opt),
                    )
                  }
                />
                {humanize(opt)}
              </label>
            ))}
            <IssueText path={path} issues={api.issues} />
            {removeButton}
          </fieldset>
        );
      }

      const one = singular(label);
      const primitive = el.kind !== 'object' && el.kind !== 'array';
      return (
        <fieldset class="st-group st-list">
          <legend>
            {label} <span class="st-count">({list.length})</span>
          </legend>
          <IssueText path={path} issues={api.issues} />
          <ol>
            {list.map((item, i) => {
              const itemPath = [...path, i];
              const controls = (
                <div class="st-item-controls">
                  <button
                    type="button"
                    class="st-link"
                    disabled={i === 0}
                    onClick={() => api.move(path, i, i - 1)}
                    aria-label={`Move up: ${one} ${i + 1}`}
                  >
                    Move up
                  </button>
                  <button
                    type="button"
                    class="st-link"
                    disabled={i === list.length - 1}
                    onClick={() => api.move(path, i, i + 1)}
                    aria-label={`Move down: ${one} ${i + 1}`}
                  >
                    Move down
                  </button>
                  <button
                    type="button"
                    class="st-link st-danger"
                    onClick={() => api.remove(path, i)}
                    aria-label={`Remove: ${one} ${i + 1}`}
                  >
                    Remove
                  </button>
                </div>
              );
              if (primitive) {
                return (
                  <li class="st-row" key={i}>
                    <FieldEditor
                      node={el}
                      value={item}
                      path={itemPath}
                      label={`${one} ${i + 1}`}
                      fieldKey={fieldKey}
                      api={api}
                    />
                    {controls}
                  </li>
                );
              }
              const hasIssue = Object.keys(api.issues).some(
                (k) => k === pathKey(itemPath) || k.startsWith(`${pathKey(itemPath)}.`),
              );
              return (
                <li key={i}>
                  <ItemDetails
                    fresh={typeof item === 'object' && item !== null && FRESH.has(item)}
                    hasIssue={hasIssue}
                  >
                    <summary>
                      {itemLabel(item, i, one)}
                      {hasIssue && <span class="st-flag"> · needs a fix</span>}
                    </summary>
                    <FieldEditor
                      node={el}
                      value={item}
                      path={itemPath}
                      label={`${one} ${i + 1}`}
                      fieldKey={fieldKey}
                      api={api}
                    />
                    {controls}
                  </ItemDetails>
                </li>
              );
            })}
          </ol>
          <button
            type="button"
            class="btn"
            onClick={() => {
              const item = defaultFor(el);
              if (typeof item === 'object' && item !== null) FRESH.add(item);
              api.insert(path, item);
            }}
          >
            Add {one.toLowerCase()}
          </button>
          {removeButton}
        </fieldset>
      );
    }

    case 'string': {
      const text = typeof value === 'string' ? value : '';
      const long = LONG.has(fieldKey) || text.length > 90;
      const common = {
        id,
        value: text,
        onInput: (e: Event) =>
          api.set(path, (e.currentTarget as HTMLInputElement | HTMLTextAreaElement).value),
        ...described,
      };
      return (
        <div class="st-field">
          <label for={id}>{label}</label>
          {long ? (
            <textarea rows={Math.min(8, Math.max(3, Math.ceil(text.length / 80)))} {...common} />
          ) : (
            <input type={node.format === 'email' ? 'email' : 'text'} {...common} />
          )}
          <IssueText path={path} issues={api.issues} />
          {removeButton}
        </div>
      );
    }

    case 'number':
      return (
        <div class="st-field st-short">
          <label for={id}>{label}</label>
          <input
            id={id}
            type="number"
            step={node.int ? 1 : 'any'}
            value={typeof value === 'number' ? value : ''}
            onInput={(e) => {
              const n = e.currentTarget.valueAsNumber;
              api.set(path, Number.isNaN(n) ? 0 : n);
            }}
            {...described}
          />
          <IssueText path={path} issues={api.issues} />
          {removeButton}
        </div>
      );

    case 'boolean':
      return (
        <div class="st-field">
          <label class="st-check">
            <input
              id={id}
              type="checkbox"
              checked={value === true}
              onChange={(e) => api.set(path, e.currentTarget.checked)}
              {...described}
            />
            {label}
          </label>
          <IssueText path={path} issues={api.issues} />
          {removeButton}
        </div>
      );

    case 'enum':
      return (
        <div class="st-field st-short">
          <label for={id}>{label}</label>
          <select
            id={id}
            value={typeof value === 'string' ? value : ''}
            onChange={(e) => api.set(path, e.currentTarget.value)}
            {...described}
          >
            {node.options.map((o) => (
              <option key={o} value={o}>
                {o}
              </option>
            ))}
          </select>
          <IssueText path={path} issues={api.issues} />
          {removeButton}
        </div>
      );

    case 'literal':
      return (
        <div class="st-field">
          <span class="st-label">{label}</span>
          <span class="st-fixed">{String(node.value)} (fixed)</span>
        </div>
      );

    case 'json':
      return <JsonField {...props} />;
  }
}
