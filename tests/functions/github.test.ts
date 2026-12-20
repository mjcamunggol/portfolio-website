import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getContents, putContents, type GitHubConfig } from '../../functions/_lib/github.ts';
import type { ApiError } from '../../functions/_lib/http.ts';

const CONFIG: GitHubConfig = {
  token: 'test-secret-github-token',
  repo: 'owner/repo',
  branch: 'main',
};
const PATH = 'src/content/portfolio.json';
const SHA = 'a'.repeat(40);
const NEW_SHA = 'b'.repeat(40);
const COMMIT_SHA = 'c'.repeat(40);

const fetchMock = vi.fn<typeof fetch>();

function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

/** GitHub wraps base64 content at 60 characters. */
function githubBase64(text: string): string {
  return (
    (
      Buffer.from(text, 'utf8')
        .toString('base64')
        .match(/.{1,60}/g) ?? []
    ).join('\n') + '\n'
  );
}

async function rejection(promise: Promise<unknown>): Promise<ApiError> {
  try {
    await promise;
  } catch (err) {
    return err as ApiError;
  }
  throw new Error('expected a rejection');
}

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('T-25 github.ts getContents (API-06)', () => {
  it('reads the file on the branch and decodes UTF-8 base64', async () => {
    const text = '{\n  "title": "Ñandú — café ✓"\n}\n';
    fetchMock.mockResolvedValue(
      json(200, { type: 'file', encoding: 'base64', content: githubBase64(text), sha: SHA }),
    );

    expect(await getContents(CONFIG, PATH)).toEqual({ text, sha: SHA });

    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(String(url)).toBe(
      'https://api.github.com/repos/owner/repo/contents/src/content/portfolio.json?ref=main',
    );
    const headers = new Headers(init?.headers);
    expect(headers.get('Authorization')).toBe('Bearer test-secret-github-token');
    expect(headers.get('Accept')).toBe('application/vnd.github+json');
    expect(headers.get('X-GitHub-Api-Version')).toBe('2022-11-28');
    expect(headers.get('User-Agent')).toBeTruthy();
    expect(init?.method ?? 'GET').toBe('GET');
  });

  it('encodes path segments and the branch', async () => {
    fetchMock.mockResolvedValue(
      json(200, { type: 'file', encoding: 'base64', content: '', sha: SHA }),
    );
    await getContents({ ...CONFIG, branch: 'feature/x y' }, 'a b/c#d.json');
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe(
      'https://api.github.com/repos/owner/repo/contents/a%20b/c%23d.json?ref=feature%2Fx%20y',
    );
  });

  it('maps a rejected token to UPSTREAM_ERROR "GitHub token rejected" (FM-06)', async () => {
    for (const status of [401, 403]) {
      fetchMock.mockResolvedValueOnce(json(status, { message: 'Bad credentials' }));
      const err = await rejection(getContents(CONFIG, PATH));
      expect(err.code).toBe('UPSTREAM_ERROR');
      expect(err.status).toBe(502);
      expect(err.message).toBe('GitHub token rejected.');
    }
  });

  it('maps a GitHub rate limit to a plain UPSTREAM_ERROR', async () => {
    fetchMock.mockResolvedValue(
      json(403, { message: 'API rate limit exceeded' }, { 'x-ratelimit-remaining': '0' }),
    );
    const err = await rejection(getContents(CONFIG, PATH));
    expect(err.code).toBe('UPSTREAM_ERROR');
    expect(err.message).not.toBe('GitHub token rejected.');
  });

  it('maps 404, 5xx, network failures and odd payloads to UPSTREAM_ERROR', async () => {
    const responses: (() => Promise<Response>)[] = [
      () => Promise.resolve(json(404, { message: 'Not Found' })),
      () => Promise.resolve(json(500, {})),
      () => Promise.reject(new TypeError('network down')),
      () => Promise.resolve(new Response('<html>', { status: 200 })),
      () => Promise.resolve(json(200, [{ type: 'file' }])),
      () => Promise.resolve(json(200, { type: 'dir', sha: SHA })),
      // Files over 1 MB come back without content.
      () => Promise.resolve(json(200, { type: 'file', encoding: 'none', content: '', sha: SHA })),
      () =>
        Promise.resolve(json(200, { type: 'file', encoding: 'base64', content: '***', sha: SHA })),
      () => Promise.resolve(json(200, { type: 'file', encoding: 'base64', content: '', sha: 'x' })),
    ];
    for (const respond of responses) {
      fetchMock.mockImplementationOnce(respond);
      const err = await rejection(getContents(CONFIG, PATH));
      expect(err.code).toBe('UPSTREAM_ERROR');
    }
  });

  it('never puts the token in an error message', async () => {
    fetchMock.mockRejectedValue(new Error('failed for test-secret-github-token'));
    const err = await rejection(getContents(CONFIG, PATH));
    expect(err.message).not.toContain('test-secret-github-token');
  });
});

describe('T-25 github.ts putContents (API-07)', () => {
  const okBody = {
    content: { sha: NEW_SHA, path: PATH },
    commit: { sha: COMMIT_SHA, html_url: `https://github.com/owner/repo/commit/${COMMIT_SHA}` },
  };

  it('commits the file with sha, branch and message, and returns the new shas', async () => {
    fetchMock.mockResolvedValue(json(200, okBody));
    const text = '{\n  "x": "café"\n}\n';

    expect(await putContents(CONFIG, PATH, text, SHA, 'content(studio): update')).toEqual({
      commitSha: COMMIT_SHA,
      newSha: NEW_SHA,
      commitUrl: `https://github.com/owner/repo/commit/${COMMIT_SHA}`,
    });

    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(String(url)).toBe(
      'https://api.github.com/repos/owner/repo/contents/src/content/portfolio.json',
    );
    expect(init?.method).toBe('PUT');
    expect(new Headers(init?.headers).get('Content-Type')).toBe('application/json');
    const sent = JSON.parse(String(init?.body)) as Record<string, unknown>;
    expect(sent).toEqual({
      message: 'content(studio): update',
      content: Buffer.from(text, 'utf8').toString('base64'),
      sha: SHA,
      branch: 'main',
    });
  });

  it('accepts 201 Created', async () => {
    fetchMock.mockResolvedValue(json(201, okBody));
    expect((await putContents(CONFIG, PATH, '{}', SHA, 'm')).newSha).toBe(NEW_SHA);
  });

  it('maps a stale sha (409, or 422 about the sha) to CONFLICT', async () => {
    fetchMock.mockResolvedValueOnce(json(409, { message: `is at ${NEW_SHA} but expected ${SHA}` }));
    expect((await rejection(putContents(CONFIG, PATH, '{}', SHA, 'm'))).code).toBe('CONFLICT');

    fetchMock.mockResolvedValueOnce(
      json(422, { message: 'Invalid request.\n\n"sha" wasn\'t supplied.' }),
    );
    const err = await rejection(putContents(CONFIG, PATH, '{}', SHA, 'm'));
    expect(err.code).toBe('CONFLICT');
    expect(err.status).toBe(409);
  });

  it('maps any other 422 to UPSTREAM_ERROR', async () => {
    fetchMock.mockResolvedValue(json(422, { message: 'Validation Failed' }));
    expect((await rejection(putContents(CONFIG, PATH, '{}', SHA, 'm'))).code).toBe(
      'UPSTREAM_ERROR',
    );
  });

  it('maps a rejected token and malformed success bodies to UPSTREAM_ERROR', async () => {
    fetchMock.mockResolvedValueOnce(json(401, { message: 'Bad credentials' }));
    expect((await rejection(putContents(CONFIG, PATH, '{}', SHA, 'm'))).message).toBe(
      'GitHub token rejected.',
    );
    fetchMock.mockResolvedValueOnce(json(200, { content: {} }));
    expect((await rejection(putContents(CONFIG, PATH, '{}', SHA, 'm'))).code).toBe(
      'UPSTREAM_ERROR',
    );
  });
});
