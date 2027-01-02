import { describe, expect, it, vi } from 'vitest';
import { ReviewState } from '../../src/core/review';
import { createGitHubProvider } from '../../src/providers/github';
import {
  mapCheck,
  mapFile,
  mapPullRequest,
  mapStatus,
  mapThreads,
  mapWorkflowRuns,
} from '../../src/providers/github/map';
import type { FileResponse } from '../../src/providers/github/responses';
import { LoadError } from '../../src/providers/provider';
import {
  checkRun,
  checkRuns,
  comment,
  comments,
  fileResponse,
  files,
  HEAD_SHA,
  pull,
  statuses,
  workflowRun,
} from '../fixtures/github';

const reference = { owner: 'octo-org', repo: 'uploader', number: 7 };
const ROOT = 'https://api.github.com/repos/octo-org/uploader';

type Reply = Response | Error;
const json = (body: unknown, headers: Record<string, string> = {}): Response =>
  new Response(JSON.stringify(body), { headers });
const failure = (status: number, headers: Record<string, string> = {}, message = ''): Response =>
  new Response(JSON.stringify({ message }), { status, headers });

/** Answers like GitHub, without a network. `overrides` are matched by the end of the path. */
function server(overrides: Record<string, (url: URL) => Reply> = {}) {
  const routes: Record<string, (url: URL) => Reply> = {
    '/pulls/7': () => json(pull()),
    '/files': () => json(files),
    '/comments': () => json(comments),
    '/check-runs': () => json({ total_count: 4, check_runs: checkRuns }),
    '/status': () => json({ state: 'failure', statuses }),
    ...overrides,
  };
  return vi.fn<typeof fetch>(async (input) => {
    const url = new URL(String(input));
    const route = Object.keys(routes).find((end) => url.pathname.endsWith(end));
    if (!route) throw new Error(`Unexpected request: ${url}`);
    const reply = routes[route]!(url);
    if (reply instanceof Error) throw reply;
    return reply;
  });
}
const load = (fetchFn: typeof fetch, token: string | null = null) =>
  createGitHubProvider(() => token, fetchFn).load(reference);
const loadError = async (fetchFn: typeof fetch): Promise<LoadError> => {
  const error = await load(fetchFn).catch((caught: unknown) => caught);
  expect(error).toBeInstanceOf(LoadError);
  return error as LoadError;
};

describe('GitHub provider', () => {
  it('maps a pull request into the neutral model', async () => {
    const fetchFn = server();
    const changeSet = await load(fetchFn);
    expect(changeSet).toMatchObject({
      id: 'github:42#7',
      reference: 'octo-org/uploader#7',
      description: 'Uploads gave up after one error.\n\nThey now retry three times.',
      headSha: HEAD_SHA,
      state: 'open',
      totals: { files: 4, additions: 10, deletions: 4 },
      incomplete: {},
    });
    expect(changeSet.files.map(({ path }) => path)).toEqual(files.map(({ filename }) => filename));
    expect(changeSet.threads).toHaveLength(3);
    expect(changeSet.checks).toHaveLength(6);
    for (const [url] of fetchFn.mock.calls) expect(String(url)).toMatch(/^https:\/\/api\.github/);
  });

  it('links files it can’t show to their place on GitHub', async () => {
    const changeSet = await load(server());
    expect(changeSet.files[0]!.url).toBeUndefined();
    expect(changeSet.files[3]!.url).toMatch(
      /^https:\/\/github\.com\/octo-org\/uploader\/pull\/7\/files#diff-[\da-f]{64}$/,
    );
  });

  it('links to all files where the browser offers no hashing', async () => {
    vi.stubGlobal('crypto', {});
    try {
      const changeSet = await load(server());
      expect(changeSet.files[3]!.url).toBe('https://github.com/octo-org/uploader/pull/7/files');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('follows pagination and keeps the order', async () => {
    const fetchFn = server({
      '/files': (url) => {
        const page = Number(url.searchParams.get('page'));
        expect(url.searchParams.get('per_page')).toBe('100');
        return json([fileResponse({ filename: `page-${page}.ts` })], {
          link: `<${ROOT}/pulls/7/files?per_page=100&page=2>; rel="next", <${ROOT}/pulls/7/files?per_page=100&page=3>; rel="last"`,
        });
      },
    });
    const { files: loaded } = await load(fetchFn);
    expect(loaded.map(({ path }) => path)).toEqual(['page-1.ts', 'page-2.ts', 'page-3.ts']);
  });

  it('stops at 3,000 items and reports incomplete comments', async () => {
    const fetchFn = server({
      '/comments': () => json([], { link: `<${ROOT}/x?per_page=100&page=45>; rel="last"` }),
    });
    const { incomplete } = await load(fetchFn);
    expect(incomplete?.threads).toContain('3,000');
    const pages = fetchFn.mock.calls.filter(([url]) => String(url).includes('/comments'));
    expect(pages).toHaveLength(30);
  });

  it('still opens without comments and checks, and says why', async () => {
    const changeSet = await load(
      server({
        '/comments': () => new TypeError('Failed to fetch'),
        '/check-runs': () => failure(403, {}, 'Resource not accessible by personal access token'),
        '/actions/runs': () => failure(403),
      }),
      'github_pat_secret',
    );
    expect(changeSet.files).toHaveLength(4);
    expect(changeSet.incomplete?.threads).toContain('couldn’t be loaded');
    expect(changeSet.incomplete?.checks).toContain('read access to Actions');
  });

  it('falls back to workflow runs when the token can’t read check runs', async () => {
    const fetchFn = server({
      '/check-runs': () => failure(403),
      '/actions/runs': (url) => {
        expect(url.searchParams.get('head_sha')).toBe(HEAD_SHA);
        expect(url.searchParams.get('per_page')).toBe('100');
        return json({ total_count: 1, workflow_runs: [workflowRun(5, { conclusion: 'failure' })] });
      },
    });
    const { checks, incomplete } = await load(fetchFn, 'github_pat_secret');
    expect(checks[0]).toMatchObject({ id: 'workflow:5', status: 'failure' });
    expect(checks).toHaveLength(1 + statuses.length);
    expect(incomplete?.checks).toContain('other than GitHub Actions');
  });

  it.each([
    ['without a token', null, () => failure(403)],
    ['at the rate limit', 'github_pat_secret', () => failure(429)],
  ])('does not ask for workflow runs %s', async (_, token, reply) => {
    // The server throws on any request it has no answer for.
    const fetchFn = server({ '/check-runs': reply });
    const { checks } = await load(fetchFn, token);
    expect(checks).toHaveLength(statuses.length);
    expect(fetchFn.mock.calls.some(([url]) => String(url).includes('/actions/'))).toBe(false);
  });

  it('keeps check runs when only the commit statuses are missing', async () => {
    const { checks, incomplete } = await load(
      server({ '/status': () => failure(403) }),
      'github_pat_secret',
    );
    expect(checks).toHaveLength(4);
    expect(incomplete?.checks).toContain('commit statuses');
    expect(incomplete?.checks).not.toContain('check runs');
  });

  it('requests comments and checks only once all files are there', async () => {
    const link = `<${ROOT}/x?per_page=100&page=3>; rel="last"`;
    const fetchFn = server({ '/files': () => json(files, { link }) });
    await load(fetchFn);
    const paths = fetchFn.mock.calls.map(([url]) =>
      new URL(String(url)).pathname.split('/').at(-1),
    );
    expect(paths).toEqual(['7', 'files', 'files', 'files', 'comments', 'check-runs', 'status']);
  });

  it('doesn’t blame a token when there is none', async () => {
    const { incomplete } = await load(server({ '/comments': () => failure(404) }));
    expect(incomplete?.threads).not.toContain('token');
  });

  it('sends a token only when there is one, and only in the header', async () => {
    const without = server();
    await load(without);
    for (const [, init] of without.mock.calls) {
      expect(init!.headers).not.toHaveProperty('Authorization');
    }
    const fetchFn = server();
    const changeSet = await load(fetchFn, 'github_pat_secret');
    for (const [url, init] of fetchFn.mock.calls) {
      expect(init!.headers).toHaveProperty('Authorization', 'Bearer github_pat_secret');
      expect(String(url)).not.toContain('secret');
    }
    expect(JSON.stringify(changeSet)).not.toContain('secret');
  });

  it('passes on that loading was cancelled', async () => {
    const controller = new AbortController();
    const provider = createGitHubProvider(
      () => null,
      async (_, init) => {
        controller.abort();
        init!.signal!.throwIfAborted();
        return json({});
      },
    );
    await expect(provider.load(reference, controller.signal)).rejects.toHaveProperty(
      'name',
      'AbortError',
    );
  });
});

describe('error mapping', () => {
  const fail = (reply: () => Reply) => loadError(server({ '/pulls/7': reply }));

  it.each([
    ['not-found', () => failure(404)],
    ['bad-token', () => failure(401)],
    ['forbidden', () => failure(403, { 'x-ratelimit-remaining': '59' }, 'Resource protected')],
    ['server', () => failure(502)],
    ['network', () => new TypeError('Failed to fetch')],
    ['network', () => new Response('<html>')],
  ])('recognises %s', async (kind, reply) => {
    expect((await fail(reply)).kind).toBe(kind);
  });

  it('reports when the hourly limit resets', async () => {
    const error = await fail(() =>
      failure(403, { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '1798845626' }),
    );
    expect(error.kind).toBe('rate-limit');
    expect(error.resetAt).toEqual(new Date(1798845626000));
  });

  it('recognises the secondary limits', async () => {
    const headers = { 'x-ratelimit-remaining': '40', 'x-ratelimit-reset': '1798845626' };
    const plain = await fail(() =>
      failure(403, headers, 'You have exceeded a secondary rate limit'),
    );
    expect(plain).toMatchObject({ kind: 'rate-limit', resetAt: null });
    const timed = await fail(() => failure(429, { ...headers, 'retry-after': '60' }));
    expect(timed.kind).toBe('rate-limit');
    expect(Math.abs(timed.resetAt!.getTime() - Date.now() - 60_000)).toBeLessThan(5_000);
  });

  it('never carries what GitHub said', async () => {
    const error = await fail(() => failure(403, {}, 'github_pat_secret is not allowed'));
    expect(`${error.message}${error.stack}`).not.toContain('secret');
  });
});

describe('mapPullRequest', () => {
  it('keeps its ID when the repository is renamed', () => {
    const base = { ...pull().base, repo: { id: 42, full_name: 'octo-org/new-name' } };
    expect(mapPullRequest(pull({ base })).id).toBe(mapPullRequest(pull()).id);
  });

  it.each([
    [{}, 'open'],
    [{ draft: true }, 'draft'],
    [{ state: 'closed' }, 'closed'],
    [{ state: 'closed', merged: true, draft: true }, 'merged'],
  ] as const)('maps %o to %s', (overrides, state) => {
    expect(mapPullRequest(pull(overrides)).state).toBe(state);
  });

  it('copes with deleted accounts, deleted forks and empty descriptions', () => {
    const mapped = mapPullRequest(
      pull({ user: null, body: null, head: { ref: 'topic', sha: 'x', repo: null } }),
    );
    expect(mapped).toMatchObject({
      author: { name: 'ghost' },
      description: '',
      headBranch: 'topic',
    });
  });

  it('names the fork a branch comes from', () => {
    const head = { ref: 'topic', sha: 'x', repo: { full_name: 'sam/uploader' } };
    expect(mapPullRequest(pull({ head })).headBranch).toBe('sam/uploader:topic');
  });
});

describe('mapFile', () => {
  const withoutPatch = (overrides: Partial<FileResponse>): FileResponse => {
    const { patch: _, ...file } = fileResponse({
      additions: 0,
      deletions: 0,
      changes: 0,
      ...overrides,
    });
    return file;
  };

  it.each([
    ['a new binary file', withoutPatch({ status: 'added' }), 'binary'],
    ['a deleted binary file', withoutPatch({ status: 'removed' }), 'binary'],
    ['a changed binary file or mode', withoutPatch({}), 'no-text-changes'],
    ['a pure rename', withoutPatch({ status: 'renamed', previous_filename: 'a' }), 'rename-only'],
    [
      'an empty file',
      withoutPatch({ status: 'added', sha: 'e69de29bb2d1d6434b8b29ae775ad8c2e48c5391' }),
      'empty',
    ],
    ['a diff GitHub left out', withoutPatch({ additions: 9000, changes: 9000 }), 'too-large'],
  ])('explains %s', (_, response, reason) => {
    const mapped = mapFile(response);
    expect(mapped.hunks).toEqual([]);
    expect(mapped.noPatchReason).toBe(reason);
  });

  it('keeps the old path and hunks of an edited rename', () => {
    const mapped = mapFile(fileResponse({ status: 'renamed', previous_filename: 'src/old.ts' }));
    expect(mapped).toMatchObject({ status: 'renamed', previousPath: 'src/old.ts' });
    expect(mapped.hunks).toHaveLength(2);
    expect(mapped.patchTruncated).toBeUndefined();
  });

  it('keeps the hunks of a deleted file', () => {
    const mapped = mapFile(
      fileResponse({
        status: 'removed',
        additions: 0,
        deletions: 2,
        patch: '@@ -1,2 +0,0 @@\n-a\n-b',
      }),
    );
    expect(mapped.status).toBe('removed');
    expect(mapped.hunks[0]!.lines).toHaveLength(2);
    expect(mapped.patchTruncated).toBeUndefined();
  });

  it('recognises a cut-off patch and reopens it when the unseen part changes', () => {
    const changeSet = (sha: string, ref = 'main') => ({
      ...mapPullRequest(pull({ base: { ...pull().base, ref } })),
      files: [mapFile(fileResponse({ additions: 500, sha }))],
      threads: [],
      checks: [],
    });
    const before = changeSet('v1');
    expect(before.files[0]!.patchTruncated).toBe(true);

    const values = new Map<string, string>();
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => void values.set(key, value),
    };
    new ReviewState(before, storage).setFileReviewed('src/upload.ts', true);
    expect(new ReviewState(changeSet('v1'), storage).isFileReviewed('src/upload.ts')).toBe(true);
    expect(new ReviewState(changeSet('v2'), storage).reviewedCount('src/upload.ts')).toBe(0);
    expect(new ReviewState(changeSet('v1', 'next'), storage).reviewedCount('src/upload.ts')).toBe(
      0,
    );
  });
});

describe('mapThreads', () => {
  it('groups replies and anchors threads to a line', () => {
    const [thread] = mapThreads(comments);
    expect(thread).toMatchObject({
      path: 'src/upload.ts',
      position: { side: 'new', line: 2 },
      outdated: false,
      url: 'https://github.com/octo-org/uploader/pull/7#discussion_r1',
    });
    expect(thread!.comments.map(({ author }) => author.name)).toEqual(['sam', 'mira-holt']);
  });

  it('anchors comments on deleted lines to the old side', () => {
    expect(mapThreads([comment(1, { side: 'LEFT', line: 9 })])[0]!.position).toEqual({
      side: 'old',
      line: 9,
    });
  });

  it('marks outdated threads and keeps file comments apart from them', () => {
    const [outdated, wholeFile] = mapThreads([
      comment(1, { line: null }),
      comment(2, { line: null, subject_type: 'file' }),
    ]);
    expect(outdated).toMatchObject({ outdated: true });
    expect(outdated!.position).toBeUndefined();
    expect(wholeFile).toMatchObject({ outdated: false });
    expect(wholeFile!.position).toBeUndefined();
  });

  it('keeps replies together when the first comment was deleted', () => {
    const threads = mapThreads([
      comment(6, { in_reply_to_id: 1 }),
      comment(5, { in_reply_to_id: 1, user: null }),
    ]);
    expect(threads).toHaveLength(1);
    expect(threads[0]!.comments.map(({ id }) => id)).toEqual(['5', '6']);
    expect(threads[0]!.comments[0]!.author.name).toBe('ghost');
  });

  it('hides HTML comments, except in code', () => {
    const code = [
      'Use `<!-- a -->` or ``<!-- b -->``:',
      '```html\n<!-- c -->\n```',
      '    <!-- d -->',
    ].join('\n\n');
    const body = `<!-- hidden\nhint -->\n${code}\n\n<!-- hidden -->`.replaceAll('\n', '\r\n');
    expect(mapThreads([comment(1, { body })])[0]!.comments[0]!.body).toBe(code);
  });

  it('drops links that are not web addresses', () => {
    expect(mapThreads([comment(1, { html_url: 'javascript:alert(1)' })])[0]!.url).toBeUndefined();
  });
});

describe('mapStatus', () => {
  it.each([
    ['success', 'success'],
    ['pending', 'running'],
    ['failure', 'failure'],
    ['error', 'failure'],
  ] as const)('maps %s to %s', (state, result) => {
    expect(mapStatus({ ...statuses[0]!, state }).status).toBe(result);
  });

  it('uses a separate ID namespace from check runs', () => {
    expect(mapStatus(statuses[0]!).id).toBe('status:20');
    expect(mapCheck(checkRun('a', 'success', { id: 20 })).id).toBe('check:20');
  });
});

describe('mapWorkflowRuns', () => {
  it('keeps the newest run per workflow and trigger', () => {
    const checks = mapWorkflowRuns([
      workflowRun(9, { status: 'in_progress', conclusion: null }),
      workflowRun(8, { conclusion: 'failure' }),
      workflowRun(7, { event: 'push' }),
      workflowRun(6, { workflow_id: 2, name: null, path: '.github/workflows/x.yml' }),
    ]);
    expect(checks.map(({ name, status }) => [name, status])).toEqual([
      ['CI (pull_request)', 'running'],
      ['CI (push)', 'success'],
      ['.github/workflows/x.yml (pull_request)', 'success'],
    ]);
  });
});

describe('mapCheck', () => {
  it.each([
    ['success', 'success'],
    ['startup_failure', 'failure'],
    ['timed_out', 'timed-out'],
    ['action_required', 'action-required'],
    ['something_new', 'neutral'],
  ])('maps the conclusion %s to %s', (conclusion, status) => {
    expect(mapCheck(checkRun('a', conclusion)).status).toBe(status);
  });

  it('maps unfinished runs', () => {
    expect(mapCheck(checkRun('a', null)).status).toBe('running');
    expect(mapCheck(checkRun('a', null, { status: 'waiting' })).status).toBe('queued');
  });
});
