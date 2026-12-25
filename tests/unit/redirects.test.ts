import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PortfolioSchema } from '../../shared/schema.ts';

interface Rule {
  from: string;
  to: string;
  status: number;
}

function readRules(): Rule[] {
  return readFileSync('public/_redirects', 'utf8')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '' && !line.startsWith('#'))
    .map((line) => {
      const parts = line.split(/\s+/);
      expect(parts, `bad rule: ${line}`).toHaveLength(3);
      const [from = '', to = '', status = ''] = parts;
      return { from, to, status: Number(status) };
    });
}

/** v1 file under /project pages/ → v2 slug (SRS §5, from v1 _redirects). */
const PROJECT_PAGES: Record<string, string> = {
  TPOS: 'tindahan-pos',
  EdgeHardwareDefectDetection: 'edge-defect-detection',
  'meeting-note-taker': 'meeting-note-taker',
  hexadecimal: 'hexadecimal-decoder',
  'fpga-alu': 'fpga-alu',
  'fsl-recognition': 'fsl-recognition',
  foodlink: 'foodlink',
  'residential-renovation': 'residential-renovation',
  'electronics-repair': 'electronics-repair',
};

const EXPECTED: Rule[] = [
  ...Object.entries(PROJECT_PAGES).flatMap(([file, slug]) => [
    { from: `/project%20pages/${file}.html`, to: `/projects/${slug}`, status: 301 },
    { from: `/project%20pages/${file}`, to: `/projects/${slug}`, status: 301 },
  ]),
  { from: '/cv', to: '/resume', status: 302 },
  { from: '/privacy-policy', to: '/privacy', status: 301 },
  {
    from: '/MarisaCamunggol%20-%20Resume.pdf',
    to: '/resume/marisa-camunggol-engineering.pdf',
    status: 301,
  },
  { from: '/resume.html', to: '/resume', status: 301 },
  { from: '/privacy.html', to: '/privacy', status: 301 },
  { from: '/index.html', to: '/', status: 301 },
  { from: '/studio.html', to: '/studio', status: 301 },
];

describe('T-28 public/_redirects matches the SRS §5 legacy URL map (FR-13)', () => {
  const rules = readRules();

  it('has exactly the SRS §5 rules', () => {
    const key = (r: Rule): string => `${r.from} ${r.to} ${r.status}`;
    expect(rules.map(key).sort()).toEqual(EXPECTED.map(key).sort());
  });

  it('has 18 project-page rules (9 files, with and without .html)', () => {
    expect(rules.filter((r) => r.from.startsWith('/project%20pages/'))).toHaveLength(18);
  });

  it('has no duplicate sources, and no rule for /project (the Function handles it)', () => {
    const sources = rules.map((r) => r.from);
    expect(new Set(sources).size).toBe(sources.length);
    expect(sources.some((s) => s === '/project' || s.startsWith('/project?'))).toBe(false);
    expect(sources).not.toContain('/project.html');
  });

  it('points every project rule at a visible project', () => {
    const data = PortfolioSchema.parse(
      JSON.parse(readFileSync('src/content/portfolio.json', 'utf8')),
    );
    const visible = new Set(data.projects.filter((p) => p.visible).map((p) => p.slug));
    for (const rule of rules.filter((r) => r.to.startsWith('/projects/'))) {
      expect(visible, rule.from).toContain(rule.to.slice('/projects/'.length));
    }
  });

  it('covers every v1 project page while legacy/ still exists', () => {
    const dir = 'legacy/project pages';
    if (!existsSync(dir)) return;
    for (const file of readdirSync(dir).filter((f) => f.endsWith('.html'))) {
      expect(PROJECT_PAGES, file).toHaveProperty(file.replace(/\.html$/, ''));
    }
  });
});
