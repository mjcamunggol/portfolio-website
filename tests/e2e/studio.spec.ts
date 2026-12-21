import { readFileSync } from 'node:fs';
import { expect, test, type Page, type Route } from '@playwright/test';

const content: unknown = JSON.parse(readFileSync('src/content/portfolio.json', 'utf8'));
const SHA = 'a'.repeat(40);
const NEW_SHA = 'b'.repeat(40);

const reply = (route: Route, status: number, body: unknown) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

interface Mock {
  signedIn: boolean;
  saves: unknown[];
  saveResponses: [number, unknown][];
  loads: number;
}

/** A stand-in for API-03 to API-07 (GitHub never called). */
async function mockStudio(page: Page, opts: Partial<Mock> = {}): Promise<Mock> {
  const state: Mock = { signedIn: false, saves: [], saveResponses: [], loads: 0, ...opts };
  await page.route('**/api/studio/session', async (route) => {
    const method = route.request().method();
    if (method === 'GET') {
      return state.signedIn
        ? reply(route, 200, { ok: true, data: { authenticated: true, expiresAt: 'later' } })
        : reply(route, 401, { ok: false, error: { code: 'UNAUTHORIZED', message: 'Sign in' } });
    }
    if (method === 'POST') {
      const { code } = route.request().postDataJSON() as { code: string };
      if (code !== 'test-passcode') {
        return reply(route, 401, {
          ok: false,
          error: { code: 'INVALID_CREDENTIALS', message: 'Wrong passcode' },
        });
      }
      state.signedIn = true;
      return reply(route, 200, { ok: true, data: { expiresAt: 'later' } });
    }
    state.signedIn = false;
    return reply(route, 200, { ok: true, data: {} });
  });
  await page.route('**/api/studio/content', async (route) => {
    if (route.request().method() === 'GET') {
      state.loads += 1;
      return state.signedIn
        ? reply(route, 200, {
            ok: true,
            data: { content, sha: SHA, path: 'src/content/portfolio.json', branch: 'main' },
          })
        : reply(route, 401, { ok: false, error: { code: 'UNAUTHORIZED', message: 'Sign in' } });
    }
    state.saves.push(route.request().postDataJSON());
    const [status, body] = state.saveResponses.shift() ?? [
      200,
      {
        ok: true,
        data: {
          commitSha: 'c'.repeat(40),
          newSha: NEW_SHA,
          commitUrl: 'https://github.com/example/repo/commit/ccc',
        },
      },
    ];
    if (status === 401) state.signedIn = false;
    return reply(route, status, body);
  });
  return state;
}

async function signIn(page: Page) {
  await page.getByLabel('Passcode').fill('test-passcode');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('tablist', { name: 'Sections' })).toBeVisible();
}

test.describe('T-46 Studio (FR-10, FR-11, API-03 to API-07 mocked)', () => {
  test('signs in, rejecting a wrong passcode first', async ({ page }) => {
    await mockStudio(page);
    await page.goto('/studio');
    await expect(page.getByLabel('Passcode')).toBeFocused();
    await page.getByLabel('Passcode').fill('wrong');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByRole('alert')).toHaveText('That passcode is not right.');
    await signIn(page);
  });

  test('edits a field, then saves the whole document with the sha', async ({ page }) => {
    const mock = await mockStudio(page, { signedIn: true });
    await page.goto('/studio');
    await page.getByRole('tab', { name: 'About' }).click();
    await page.getByLabel('Title', { exact: true }).fill('About me');
    await expect(page.getByText('Unsaved changes')).toBeVisible();
    await page.getByLabel(/commit message/).fill('rename the about section');
    await page.getByRole('button', { name: 'Validate and save' }).click();

    await expect(page.getByText('Saved and committed.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'View the commit' })).toHaveAttribute(
      'href',
      'https://github.com/example/repo/commit/ccc',
    );
    const saved = mock.saves[0] as {
      content: { about: { title: string } };
      sha: string;
      message: string;
    };
    expect(saved.sha).toBe(SHA);
    expect(saved.message).toBe('rename the about section');
    expect(saved.content.about.title).toBe('About me');
  });

  test('blocks an invalid save and marks the field', async ({ page }) => {
    const mock = await mockStudio(page, { signedIn: true });
    await page.goto('/studio');
    await page.getByRole('tab', { name: 'About' }).click();
    const title = page.getByLabel('Title', { exact: true });
    await title.fill('');
    await page.getByRole('button', { name: 'Validate and save' }).click();
    await expect(page.getByText(/field needs a fix|fields need a fix/)).toBeVisible();
    await expect(title).toHaveAttribute('aria-invalid', 'true');
    await expect(title).toHaveAccessibleDescription('Must not be empty');
    expect(mock.saves).toHaveLength(0);
  });

  test('adds and removes list items from the schema shape', async ({ page }) => {
    await mockStudio(page, { signedIn: true });
    await page.goto('/studio');
    await page.getByRole('tab', { name: 'Education' }).click();
    const items = page.locator('#st-panel > .st-list > ol > li');
    const before = await items.count();
    await page.getByRole('button', { name: 'Add education' }).click();
    await expect(items).toHaveCount(before + 1);
    await page.getByRole('button', { name: `Remove: Education ${before + 1}` }).click();
    await expect(items).toHaveCount(before);
  });

  test('409 conflict: keeps my version and loads the latest', async ({ page }) => {
    const mock = await mockStudio(page, {
      signedIn: true,
      saveResponses: [[409, { ok: false, error: { code: 'CONFLICT', message: 'Reload' } }]],
    });
    await page.goto('/studio');
    await page.getByRole('tab', { name: 'About' }).click();
    await page.getByLabel('Title', { exact: true }).fill('My edit');
    await page.getByRole('button', { name: 'Validate and save' }).click();
    await expect(page.getByText('The content changed on GitHub')).toBeVisible();
    await expect(page.getByLabel('Your version (JSON)')).toHaveValue(/"title": "My edit"/);

    await page.getByRole('button', { name: 'Load the latest version' }).click();
    await expect.poll(() => mock.loads).toBe(2);
    await expect(page.getByLabel('Your version (JSON)')).toHaveValue(/"title": "My edit"/);
  });

  test('401 on save: sign in again and the save retries with the edits', async ({ page }) => {
    const mock = await mockStudio(page, {
      signedIn: true,
      saveResponses: [[401, { ok: false, error: { code: 'UNAUTHORIZED', message: 'Expired' } }]],
    });
    await page.goto('/studio');
    await page.getByRole('tab', { name: 'About' }).click();
    await page.getByLabel('Title', { exact: true }).fill('Kept edit');
    await page.getByRole('button', { name: 'Validate and save' }).click();
    await expect(page.getByText('Your session expired')).toBeVisible();
    await page.getByLabel('Passcode').fill('test-passcode');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByText('Saved and committed.')).toBeVisible();
    expect(mock.saves).toHaveLength(2);
    expect((mock.saves[1] as { content: { about: { title: string } } }).content.about.title).toBe(
      'Kept edit',
    );
  });

  test('raw JSON tab applies a whole document', async ({ page }) => {
    await mockStudio(page, { signedIn: true });
    await page.goto('/studio');
    await page.getByRole('tab', { name: 'Raw JSON' }).click();
    const raw = page.getByLabel('Whole document (JSON)');
    await raw.fill('{ not json');
    await page.getByRole('button', { name: 'Apply to the editor' }).click();
    await expect(page.getByText(/Not valid JSON/)).toBeVisible();
  });
});
