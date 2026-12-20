import type { Portfolio } from '../../shared/schema.ts';

/** A minimal, valid v2 document. Each call returns a fresh copy that is safe to mutate. */
export function validPortfolio(): Portfolio {
  return {
    schemaVersion: 2,
    lastUpdated: '2026-12-20',
    profile: {
      fullName: 'Test Person',
      displayName: 'Test',
      title: 'Engineer',
      shortTitle: 'Eng',
      location: 'Somewhere',
      availability: { active: true, label: 'Open to work' },
      intro: {
        headline: 'Building things',
        subtitle: 'Subtitle',
        ctas: [{ label: 'Work', href: '#projects' }],
      },
      contact: { email: 'test@example.com', showPhone: false, website: 'https://example.com' },
      socials: { github: 'https://github.com/example', viber: 'viber://chat?number=639000000000' },
    },
    about: { title: 'About', paragraphs: ['Hello.'], badges: [], stats: [] },
    education: [{ id: 'school', institution: 'School', degree: 'BS', period: '2024', details: [] }],
    experience: [
      {
        id: 'job',
        role: 'Role',
        company: 'Co',
        location: 'City',
        period: '2024',
        bullets: ['Did work.'],
        audiences: ['automation'],
      },
    ],
    stack: [{ id: 'python', label: 'Python', icon: '/media/stack/python.png' }],
    skills: [{ id: 'ai', category: 'AI', items: ['Python'], audiences: ['engineering'] }],
    projects: [
      {
        id: 'alpha',
        slug: 'alpha',
        order: 1,
        visible: true,
        featured: true,
        title: 'Alpha',
        headline: 'Alpha headline',
        category: 'Web',
        audiences: ['engineering', 'automation'],
        summary: 'Summary.',
        tags: ['TS'],
        links: { github: 'https://github.com/example/alpha' },
        heroMedia: {
          kind: 'video',
          src: '/media/alpha.mp4',
          poster: '/media/alpha-poster.webp',
          alt: 'Demo',
        },
        overview: ['Overview.'],
        sections: [
          {
            heading: 'Step 1',
            body: ['Body.'],
            media: [{ kind: 'image', src: '/media/alpha-1.webp', alt: 'Shot' }],
          },
        ],
      },
    ],
    certifications: [
      {
        id: 'cert',
        title: 'Cert',
        issuer: 'Uni',
        category: 'Math',
        pdfUrl: '/certificates/cert.pdf',
        thumbUrl: '/certificates/thumbs/cert.webp',
        verifyUrl: 'https://coursera.org/verify/ABC',
        featured: true,
      },
    ],
    resume: {
      defaultVariant: 'engineering',
      maxProjects: 6,
      maxCerts: 8,
      variants: {
        engineering: {
          path: '/resume',
          label: 'Eng',
          headline: 'Eng headline',
          summary: 'Eng summary.',
          audience: 'engineering',
        },
        automation: {
          path: '/resume/va',
          label: 'VA',
          headline: 'VA headline',
          summary: 'VA summary.',
          audience: 'automation',
        },
      },
      additionalProjects: [],
    },
  };
}
