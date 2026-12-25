/**
 * T-26 / ADR-11: build the chat assistant's grounding context from
 * src/content/portfolio.json into functions/_generated/chat-context.json,
 * which `functions/api/chat.ts` bundles. The context matches the deployed
 * content exactly and costs no fetch per request.
 *
 * Only what public pages show goes in: hidden projects are left out (via
 * `createContent`), and so are the phone number and the Viber link (which
 * carries the number) whatever `showPhone` says (SRS §6.5). The output must
 * stay within 24 KB (API-01); the script fails otherwise.
 *
 * Usage: node scripts/build-chat-context.ts [in] [out]
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PortfolioSchema, type Portfolio } from '../shared/schema.ts';
import { createContent } from '../src/lib/content.ts';

/** API-01: the context file is at most 24 KB. */
export const MAX_CONTEXT_BYTES = 24 * 1024;

export interface ChatContext {
  lastUpdated: string;
  ownerName: string;
  context: string;
}

const list = (items: readonly string[]): string => items.join(', ');

export function buildChatContext(data: Portfolio): ChatContext {
  const content = createContent(data);
  const profile = content.getProfile();
  const about = content.getAbout();
  const lines: string[] = [];
  const push = (...more: (string | undefined | false)[]): void => {
    for (const line of more) if (typeof line === 'string') lines.push(line);
  };

  push(
    `# ${profile.fullName} (${profile.displayName}): ${profile.title}`,
    `Location: ${profile.location}`,
    `Availability: ${profile.availability.active ? profile.availability.label : 'Please ask through the contact form'}`,
    `Headline: ${profile.intro.headline} ${profile.intro.subtitle}`,
    `Email: ${profile.contact.email}`,
    `Website: ${profile.contact.website}`,
    profile.socials.github !== undefined && `GitHub: ${profile.socials.github}`,
    profile.socials.linkedin !== undefined && `LinkedIn: ${profile.socials.linkedin}`,
    'Contact: the contact form at /#contact',
    `Resume pages: ${list(
      Object.values(data.resume.variants).map((v) => `${v.label} at ${v.path}`),
    )}`,
    'All projects: /projects',
    '',
    `## ${about.title}`,
    ...about.paragraphs,
    about.currentlyExploring !== undefined && `Currently exploring: ${about.currentlyExploring}`,
    about.stats.length > 0 &&
      `Highlights: ${list(about.stats.map((s) => `${s.value} ${s.label}`))}`,
    about.badges.length > 0 && `Badges: ${list(about.badges)}`,
    '',
    '## Education',
  );
  for (const e of content.getEducation()) {
    push(`- ${e.degree}, ${e.institution} (${e.period})`, ...e.details.map((d) => `  - ${d}`));
  }

  push('', '## Experience');
  for (const x of content.getExperience()) {
    push(
      `- ${x.role}, ${x.company}, ${x.location} (${x.period})`,
      ...x.bullets.map((b) => `  - ${b}`),
    );
  }

  push('', '## Skills');
  for (const s of content.getSkills()) push(`- ${s.category}: ${list(s.items)}`);
  push(`- Tools and stack: ${list(content.getStack().map((s) => s.label))}`);

  push('', '## Projects');
  for (const p of content.getProjects()) {
    const links = [
      p.links.github !== undefined && `code ${p.links.github}`,
      p.links.live !== undefined && `live ${p.links.live}`,
    ].filter((l): l is string => typeof l === 'string');
    push(
      `### ${p.title} (page: /projects/${p.slug})`,
      `${p.headline}. Category: ${p.category}.`,
      p.role !== undefined && `Role: ${p.role}`,
      p.period !== undefined && `Period: ${p.period}`,
      p.tags.length > 0 && `Tags: ${list(p.tags)}`,
      links.length > 0 && `Links: ${list(links)}`,
      p.summary,
      ...p.overview,
    );
    for (const s of p.sections) push(`${s.heading}: ${s.body.join(' ')}`);
  }

  if (data.resume.additionalProjects.length > 0) {
    push('', '## Other projects');
    for (const p of data.resume.additionalProjects) push(`- ${p.title}: ${p.summary}`);
  }

  push('', '## Certifications');
  for (const c of content.getCertifications()) {
    push(
      `- ${c.title}, ${c.issuer}${c.issuedOn !== undefined ? ` (${c.issuedOn})` : ''}` +
        (c.verifyUrl !== undefined ? `, verify: ${c.verifyUrl}` : ''),
    );
  }

  return {
    lastUpdated: content.lastUpdated,
    ownerName: profile.fullName,
    context: lines.join('\n'),
  };
}

/** The file text: pretty JSON with a trailing newline. */
export function serializeChatContext(context: ChatContext): string {
  return `${JSON.stringify(context, null, 2)}\n`;
}

function main(): void {
  const input = process.argv[2] ?? 'src/content/portfolio.json';
  const output = process.argv[3] ?? 'functions/_generated/chat-context.json';

  const parsed = PortfolioSchema.safeParse(JSON.parse(readFileSync(input, 'utf8')));
  if (!parsed.success) {
    console.error(`${input}: not valid schema v2. Run npm run check:data for details.`);
    process.exit(1);
  }

  const text = serializeChatContext(buildChatContext(parsed.data));
  const bytes = Buffer.byteLength(text, 'utf8');
  if (bytes > MAX_CONTEXT_BYTES) {
    console.error(`${output}: ${bytes} bytes, over the ${MAX_CONTEXT_BYTES}-byte limit (API-01).`);
    process.exit(1);
  }

  mkdirSync(dirname(output), { recursive: true });
  writeFileSync(output, text);
  console.log(`${output}: ${bytes} bytes (limit ${MAX_CONTEXT_BYTES}).`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main();
}
