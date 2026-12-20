import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PortfolioSchema } from '../../shared/schema.ts';
import {
  buildChatContext,
  MAX_CONTEXT_BYTES,
  serializeChatContext,
} from '../../scripts/build-chat-context.ts';
import { validPortfolio } from '../fixtures/portfolio.ts';

describe('T-26 build-chat-context (ADR-11, T-TEST-02)', () => {
  it('fits the real content within 24 KB', () => {
    const data = PortfolioSchema.parse(
      JSON.parse(readFileSync('src/content/portfolio.json', 'utf8')),
    );
    const text = serializeChatContext(buildChatContext(data));
    expect(Buffer.byteLength(text, 'utf8')).toBeLessThanOrEqual(MAX_CONTEXT_BYTES);
  });

  it('carries the owner name, lastUpdated and the main sections', () => {
    const data = validPortfolio();
    const result = buildChatContext(data);
    expect(result.ownerName).toBe(data.profile.fullName);
    expect(result.lastUpdated).toBe(data.lastUpdated);
    for (const heading of ['## Education', '## Experience', '## Skills', '## Projects']) {
      expect(result.context).toContain(heading);
    }
    const project = data.projects.find((p) => p.visible);
    expect(result.context).toContain(`/projects/${project?.slug ?? ''}`);
    expect(result.context).toContain(data.profile.contact.email);
  });

  it('leaves out hidden projects', () => {
    const data = validPortfolio();
    const first = data.projects[0];
    if (!first) throw new Error('fixture has no project');
    data.projects.push({
      ...first,
      id: 'secret',
      slug: 'secret',
      order: 99,
      visible: false,
      title: 'Secret Thing',
    });
    const { context } = buildChatContext(data);
    expect(context).not.toContain('Secret Thing');
    expect(context).not.toContain('/projects/secret');
  });

  it('never includes the phone number or the Viber link, even with showPhone', () => {
    const data = validPortfolio();
    data.profile.contact.phone = '+63 912 345 6789';
    data.profile.contact.showPhone = true;
    data.profile.socials.viber = 'viber://chat?number=639123456789';
    const { context } = buildChatContext(data);
    expect(context).not.toContain('912 345 6789');
    expect(context).not.toContain('639123456789');
    expect(context.toLowerCase()).not.toContain('viber');
  });

  it('uses the label only when availability is active', () => {
    const data = validPortfolio();
    data.profile.availability = { active: false, label: 'Open to work' };
    expect(buildChatContext(data).context).not.toContain('Open to work');
    data.profile.availability.active = true;
    expect(buildChatContext(data).context).toContain('Availability: Open to work');
  });

  it('serializes as pretty JSON with a trailing newline', () => {
    const text = serializeChatContext(buildChatContext(validPortfolio()));
    expect(text.endsWith('}\n')).toBe(true);
    expect(JSON.parse(text)).toHaveProperty('context');
  });
});
