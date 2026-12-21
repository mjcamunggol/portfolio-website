/**
 * T-54: the CSP blocks eval. Zod 4 probes for it with `new Function` while it
 * builds object schemas, and the browser reports that as a CSP violation even
 * though Zod catches the error. `jitless` skips the probe; validation is the
 * same, minus the compiled fast path. Import this before anything that builds
 * a schema (ES modules run in import order).
 */
import { config } from 'zod';

config({ jitless: true });
