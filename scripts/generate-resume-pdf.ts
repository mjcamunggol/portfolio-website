/**
 * T-53 / FR-07, ADR-08: print both resume variants from the built site into
 * `dist/resume/*.pdf`, so the PDFs always match the content they ship with.
 *
 * Run after `npm run build`: `npm run resume:pdf`. It serves `dist/` with
 * `astro preview`, prints each variant with Chromium (US Letter, the size
 * Philippine "short bond" and US clients both use) and fails if a PDF is
 * empty or longer than 2 pages.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { RESUME_VARIANTS, type ResumeVariant } from '../shared/schema.ts';
import { RESUME_PDF } from '../src/lib/resume.ts';

export const MAX_PAGES = 2;
const PORT = 4323;
const ORIGIN = `http://localhost:${PORT}`;

/** Each variant's page, and where its PDF goes under dist/ (names from RESUME_PDF). */
export const PDF_FILES: Record<ResumeVariant, { page: string; file: string }> = {
  engineering: { page: '/resume', file: RESUME_PDF.engineering.slice(1) },
  automation: { page: '/resume/va', file: RESUME_PDF.automation.slice(1) },
};

/** Page objects in a PDF (`/Type /Page`, not `/Pages`). */
export function countPdfPages(pdf: Uint8Array): number {
  return (
    Buffer.from(pdf)
      .toString('latin1')
      .match(/\/Type\s*\/Page(?!s)/g)?.length ?? 0
  );
}

async function waitForServer(url: string, timeoutMs: number): Promise<void> {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`The preview server did not start at ${url}.`);
}

function startPreview(): ChildProcess {
  const astro = join('node_modules', 'astro', 'bin', 'astro.mjs');
  return spawn(process.execPath, [astro, 'preview', '--port', String(PORT)], {
    stdio: 'ignore',
  });
}

export async function generateResumePdfs(outDir = 'dist'): Promise<string[]> {
  const server = startPreview();
  const written: string[] = [];
  try {
    await waitForServer(`${ORIGIN}/resume`, 60_000);
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage();
      for (const variant of RESUME_VARIANTS) {
        const { page: path, file } = PDF_FILES[variant];
        const res = await page.goto(`${ORIGIN}${path}`, { waitUntil: 'networkidle' });
        if (!res?.ok()) throw new Error(`${path} answered ${res?.status() ?? 'nothing'}.`);
        await page.emulateMedia({ media: 'print' });
        const pdf = await page.pdf({ format: 'Letter', preferCSSPageSize: false });
        const pages = countPdfPages(pdf);
        if (pages < 1 || pages > MAX_PAGES) {
          throw new Error(`${path} printed ${pages} pages; it must be 1 to ${MAX_PAGES}.`);
        }
        const target = join(outDir, file);
        mkdirSync(dirname(target), { recursive: true });
        writeFileSync(target, pdf);
        written.push(`${target} (${pages} ${pages === 1 ? 'page' : 'pages'})`);
      }
    } finally {
      await browser.close();
    }
  } finally {
    server.kill();
  }
  return written;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  generateResumePdfs()
    .then((files) => {
      for (const f of files) console.log(`Wrote ${f}`);
    })
    .catch((error: unknown) => {
      console.error(error instanceof Error ? error.message : error);
      process.exitCode = 1;
    });
}
