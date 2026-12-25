import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PortfolioSchema, type Portfolio } from '../../shared/schema.ts';
import { migrateV1, type V1Portfolio } from '../../scripts/migrate-v1.ts';
import {
  checkFacts,
  diffFacts,
  extractV1Facts,
  extractV2Facts,
  parseAllowlist,
  type AllowEntry,
} from '../../scripts/check-facts.ts';

const V1_PATH = 'legacy/data/portfolio-data.json';
const hasLegacy = existsSync(V1_PATH);

const loadV1 = (): V1Portfolio => JSON.parse(readFileSync(V1_PATH, 'utf8')) as V1Portfolio;
const migrated = (v1: V1Portfolio): Portfolio => PortfolioSchema.parse(migrateV1(v1));

describe.skipIf(!hasLegacy)('T-14 / T-TEST-03 facts preserved (FR-17)', () => {
  const run = (edit: (d: Portfolio) => void, allow: AllowEntry[] = [], v1 = loadV1()) => {
    const v2 = migrated(v1);
    edit(v2);
    return checkFacts(v1, v2, allow);
  };

  it('finds no differences between v1 and a fresh migration', () => {
    const v1 = loadV1();
    expect(diffFacts(extractV1Facts(v1), extractV2Facts(migrated(v1)))).toEqual([]);
  });

  it('covers every fact field the SRS lists', () => {
    const keys = [...extractV1Facts(loadV1()).keys()];
    for (const expected of [
      'profile.fullName',
      'profile.location',
      'profile.contact.email',
      'profile.contact.phone',
      'profile.contact.showPhone',
      'profile.contact.website',
      'profile.socials.github',
      'profile.socials.viber',
      'education[mapua-cpe].institution',
      'education[mapua-cpe].degree',
      'education[mapua-cpe].period',
      'experience[csr-2024].company',
      'experience[csr-2024].role',
      'experience[csr-2024].period',
      'projects[the-forts-resort].slug',
      'projects[the-forts-resort].title',
      'projects[the-forts-resort].role',
      'projects[the-forts-resort].tags',
      'projects[the-forts-resort].links.github',
      'projects[the-forts-resort].links.live',
      'certifications[fpga-hdl].title',
      'certifications[fpga-hdl].issuer',
      'certifications[fpga-hdl].pdfUrl',
      'about.stats.values',
    ]) {
      expect(keys).toContain(expected);
    }
  });

  it('allows rewritten copy that is not a fact field', () => {
    const problems = run((d) => {
      d.projects[0]!.summary = 'Shorter summary.';
      d.about.stats[0]!.label = 'Projects shipped';
      d.education.reverse();
      d.projects[0]!.tags.reverse();
    });
    expect(problems).toEqual([]);
  });

  it('reports a changed fact with its path and both values', () => {
    const problems = run((d) => (d.education[0]!.period = '2024 – 2027'));
    expect(problems).toEqual([
      {
        at: 'education[mapua-cpe].period',
        message: expect.stringContaining('"2024 – 2027"'),
      },
    ]);
  });

  it('reports a fact that was dropped, including an empty v1 value staying absent', () => {
    const problems = run((d) => delete d.projects[0]!.links.live);
    expect(problems.map((p) => p.at)).toEqual(['projects[the-forts-resort].links.live']);
  });

  it('reports a fact that was added where v1 had none', () => {
    const problems = run((d) => (d.profile.socials.linkedin = 'https://linkedin.com/in/x'));
    expect(problems.map((p) => p.at)).toEqual(['profile.socials.linkedin']);
  });

  it('reports every fact of a removed item', () => {
    const problems = run((d) => (d.certifications = d.certifications.slice(1)));
    const removed = loadV1().certifications[0]!.id;
    expect(problems.map((p) => p.at)).toEqual(
      expect.arrayContaining([
        `certifications[${removed}].title`,
        `certifications[${removed}].issuer`,
        `certifications[${removed}].pdfUrl`,
      ]),
    );
  });

  it('reports a changed stat value but not a reordered one', () => {
    expect(run((d) => d.about.stats.reverse())).toEqual([]);
    expect(run((d) => (d.about.stats[0]!.value = '12+')).map((p) => p.at)).toEqual([
      'about.stats.values',
    ]);
  });

  it('accepts a difference that the allowlist records with a reason', () => {
    const v1 = loadV1();
    const from = v1.education[0]!.period;
    const allow: AllowEntry[] = [
      {
        path: 'education[mapua-cpe].period',
        from,
        to: '2024 – 2027',
        reason: 'Owner confirmed the end year in chat.',
      },
    ];
    expect(run((d) => (d.education[0]!.period = '2024 – 2027'), allow, v1)).toEqual([]);
  });

  it('does not let an allowlist entry cover a different new value', () => {
    const v1 = loadV1();
    const allow: AllowEntry[] = [
      {
        path: 'education[mapua-cpe].period',
        from: v1.education[0]!.period,
        to: '2024 – 2027',
        reason: 'Owner confirmed the end year in chat.',
      },
    ];
    const problems = run((d) => (d.education[0]!.period = '2024 – 2028'), allow, v1);
    expect(problems.map((p) => p.at)).toEqual([
      'education[mapua-cpe].period',
      'migration-allowlist[0]',
    ]);
  });

  it('reports a stale allowlist entry that no longer matches any difference', () => {
    const allow: AllowEntry[] = [
      { path: 'profile.fullName', from: 'A', to: 'B', reason: 'Old rename.' },
    ];
    expect(run(() => {}, allow)).toEqual([
      { at: 'migration-allowlist[0]', message: expect.stringMatching(/stale/i) },
    ]);
  });
});

describe('T-14 allowlist format', () => {
  it('parses a valid allowlist', () => {
    expect(
      parseAllowlist({
        entries: [{ path: 'profile.fullName', from: 'A', to: null, reason: 'Removed by owner.' }],
      }),
    ).toEqual([{ path: 'profile.fullName', from: 'A', to: null, reason: 'Removed by owner.' }]);
  });

  it('requires a non-empty reason on every entry', () => {
    expect(() =>
      parseAllowlist({ entries: [{ path: 'profile.fullName', from: 'A', to: 'B', reason: ' ' }] }),
    ).toThrow(/reason/);
    expect(() =>
      parseAllowlist({ entries: [{ path: 'profile.fullName', from: 'A', to: 'B' }] }),
    ).toThrow(/reason/);
  });

  it('rejects unknown fields', () => {
    expect(() => parseAllowlist({ entries: [], extra: true })).toThrow();
  });
});
