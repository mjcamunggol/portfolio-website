/**
 * The two audience tracks (FR-03). Kept apart from schema.ts so browser
 * islands can import them without pulling Zod into the client bundle (NFR-01).
 */
export const AUDIENCES = ['engineering', 'automation'] as const;
export type AudienceName = (typeof AUDIENCES)[number];
