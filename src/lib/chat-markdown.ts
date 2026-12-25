/**
 * T-44 / API-01: the reply's light markdown (paragraphs, `- ` bullets,
 * `**bold**`, `[text](url)` and bare URLs) parsed into a tree the widget
 * renders as text nodes, never as HTML (AGENTS.md). Links are kept only for
 * https URLs and site paths; anything else stays literal text.
 */
export type Inline =
  | { type: 'text'; text: string }
  | { type: 'strong'; text: string }
  | { type: 'link'; text: string; href: string };

export type Block = { type: 'p'; parts: Inline[] } | { type: 'ul'; items: Inline[][] };

const SAFE_HREF = /^(https:\/\/[^\s<>"']+|\/(?!\/)[^\s<>"']*)$/;

// Order matters: markdown links, then bold, then bare https URLs, then site paths.
const TOKEN =
  /\[([^\]\n]+)\]\(([^)\s]+)\)|\*\*([^*\n]+)\*\*|(https:\/\/[^\s<>"')]+[^\s<>"').,;:!?])|((?<=^|\s)\/[a-z0-9#][^\s<>"')]*[^\s<>"').,;:!?])/gi;

function parseInline(line: string): Inline[] {
  const parts: Inline[] = [];
  let last = 0;
  const pushText = (text: string) => {
    if (text === '') return;
    const prev = parts.at(-1);
    if (prev?.type === 'text') prev.text += text;
    else parts.push({ type: 'text', text });
  };

  for (const m of line.matchAll(TOKEN)) {
    const [whole, linkText, linkHref, bold, url, path] = m;
    const at = m.index;
    pushText(line.slice(last, at));
    if (linkText !== undefined && linkHref !== undefined) {
      if (SAFE_HREF.test(linkHref)) parts.push({ type: 'link', text: linkText, href: linkHref });
      else pushText(whole);
    } else if (bold !== undefined) {
      parts.push({ type: 'strong', text: bold });
    } else {
      const href = url ?? path ?? '';
      if (SAFE_HREF.test(href)) parts.push({ type: 'link', text: href, href });
      else pushText(whole);
    }
    last = at + whole.length;
  }
  pushText(line.slice(last));
  return parts;
}

const BULLET = /^\s*[-*•]\s+/;

export function parseReply(reply: string): Block[] {
  const blocks: Block[] = [];
  let para: string[] = [];
  let list: Inline[][] | null = null;

  const flushPara = () => {
    if (para.length > 0) blocks.push({ type: 'p', parts: parseInline(para.join(' ')) });
    para = [];
  };
  const flushList = () => {
    if (list && list.length > 0) blocks.push({ type: 'ul', items: list });
    list = null;
  };

  for (const raw of reply.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trim();
    if (line === '') {
      flushPara();
      flushList();
    } else if (BULLET.test(line)) {
      flushPara();
      list ??= [];
      list.push(parseInline(line.replace(BULLET, '')));
    } else {
      flushList();
      para.push(line);
    }
  }
  flushPara();
  flushList();
  return blocks;
}
