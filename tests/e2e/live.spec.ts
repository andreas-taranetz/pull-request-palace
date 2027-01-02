import { expect, test, type Page, type Route } from '@playwright/test';
import type {
  FileResponse,
  PullRequestResponse,
  ReviewCommentResponse,
} from '../../src/providers/github/responses';
import {
  checkRuns,
  comment,
  comments,
  fileResponse,
  files,
  pull,
  statuses,
} from '../fixtures/github';

const PR_URL = 'https://github.com/octo-org/uploader/pull/7';
const SHARE_LINK = `./?pr=${encodeURIComponent(PR_URL)}`;
const TOKEN = 'github_pat_0123456789abcdef';
const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': '*, authorization',
  'access-control-expose-headers': 'Link, Retry-After, X-RateLimit-Remaining, X-RateLimit-Reset',
};

interface Repository {
  pull?: PullRequestResponse;
  files?: FileResponse[];
  comments?: ReviewCommentResponse[];
  /** Replaces the answer to every request, for error states. */
  reply?: (route: Route) => Promise<void>;
}

/** Stands in for api.github.com. Change the returned object to change later answers. */
async function mockGitHub(page: Page, repository: Repository = {}): Promise<Repository> {
  await page.route('https://api.github.com/**', async (route) => {
    if (repository.reply) return repository.reply(route);
    const url = new URL(route.request().url());
    const send = (json: unknown, headers = {}) =>
      route.fulfill({ json, headers: { ...CORS, ...headers } });
    if (url.pathname.endsWith('/files')) {
      const all = repository.files ?? files;
      const number = Number(url.searchParams.get('page'));
      const last = Math.ceil(all.length / 100);
      const link = `<https://api.github.com/x?per_page=100&page=${last}>; rel="last"`;
      return send(all.slice((number - 1) * 100, number * 100), last > 1 ? { link } : {});
    }
    if (url.pathname.endsWith('/comments')) return send(repository.comments ?? comments);
    if (url.pathname.endsWith('/check-runs'))
      return send({ total_count: 4, check_runs: checkRuns });
    if (url.pathname.endsWith('/status')) return send({ state: 'failure', statuses });
    return send(repository.pull ?? pull());
  });
  return repository;
}

const replyWith =
  (status: number, headers: Record<string, string> = {}) =>
  (route: Route): Promise<void> =>
    route.fulfill({ status, json: { message: 'no' }, headers: { ...CORS, ...headers } });

const title = (page: Page) => page.getByRole('heading', { level: 1 });
const message = (page: Page) => page.locator('#pr-message');
const progress = (page: Page) => page.locator('.progress-text');
const linkField = (page: Page) => page.getByRole('textbox', { name: 'GitHub pull request' });
const tokenField = (page: Page) => page.getByRole('textbox', { name: 'GitHub access token' });
const openFile = (page: Page, name: RegExp) => page.getByRole('button', { name }).click();

test.beforeEach(({ page }) => {
  page.on('pageerror', (error) => {
    throw error;
  });
});

test('opens a pull request from the link field, talking only to GitHub', async ({
  page,
  context,
  baseURL,
}) => {
  await mockGitHub(page);
  const requests: string[] = [];
  page.on('request', (request) => requests.push(request.url()));
  await page.goto('./');
  await linkField(page).fill(`${PR_URL}/files?w=1`);
  await page.getByRole('button', { name: 'Step inside' }).click();

  await expect(title(page)).toContainText('Retry failed uploads');
  await expect(title(page)).toBeFocused();
  expect(new URL(page.url()).searchParams.get('pr')).toBe(PR_URL);
  await expect(page.getByRole('region', { name: 'Description' })).not.toContainText('<!--');
  const others = requests.filter((url) => !url.startsWith(baseURL!));
  expect(others.every((url) => url.startsWith('https://api.github.com/repos/'))).toBe(true);
  expect(others).toHaveLength(5);
  expect(await context.cookies()).toEqual([]);

  await page.goBack();
  await expect(linkField(page)).toBeVisible();
});

test('reviews through a share link, and a new push reopens only changed hunks', async ({
  page,
}) => {
  const repository = await mockGitHub(page);
  await page.goto(SHARE_LINK);
  await openFile(page, /upload\.ts/);
  const boxes = page.getByRole('checkbox', { name: 'Reviewed', exact: true });
  await boxes.nth(0).check();
  await boxes.nth(1).check();
  await expect(progress(page)).toHaveText('2 of 5 hunks, 1 of 4 files reviewed');

  await page.reload();
  await expect(progress(page)).toHaveText('2 of 5 hunks, 1 of 4 files reviewed');

  const patch = fileResponse().patch!.replace('export { retry }', 'export { retry, limit }');
  repository.pull = pull({ head: { ...pull().head, sha: 'next' } });
  repository.files = [fileResponse({ sha: 'next', patch }), ...files.slice(1)];
  await page.reload();
  await expect(progress(page)).toHaveText('1 of 5 hunks, 0 of 4 files reviewed');
});

test('shows comments where they belong', async ({ page }) => {
  await mockGitHub(page);
  await page.goto(SHARE_LINK);
  const upload = page.getByRole('button', { name: /upload\.ts/ });
  await expect(upload).toContainText('2 comment threads');
  await page.getByText('Comments elsewhere').click();
  await expect(page.getByText('This file is not needed')).toBeVisible();

  await upload.click();
  const anchored = page.locator('.line--addition + .thread-row').first();
  await expect(anchored).toContainText('Should this back off?');
  await expect(anchored).toContainText('Good point, **done**.');
  await expect(anchored.getByRole('link')).toHaveAttribute('href', `${PR_URL}#discussion_r1`);
  const others = page.getByRole('region', { name: 'Other comments on this file' });
  await expect(others).toContainText('Outdated');
  await expect(others).toContainText('Typo in the old version');
});

test('summarizes checks', async ({ page }) => {
  await mockGitHub(page);
  await page.goto(SHARE_LINK);
  const checks = page.locator('.checks');
  await expect(checks.locator('summary')).toContainText('2 failed, 2 running, 2 passed');
  await expect(checks.getByRole('listitem').first()).toContainText('e2efailed');
  await expect(checks.getByRole('link', { name: 'build' })).toHaveAttribute('href', /runs\/build$/);
});

test('explains files without a diff and links to GitHub', async ({ page, isMobile }) => {
  await mockGitHub(page);
  await page.goto(SHARE_LINK);
  await openFile(page, /big\.ts/);
  await expect(page.locator('.no-patch')).toContainText('too large');
  await expect(page.locator('.no-patch').getByRole('link')).toHaveAttribute('href', /#diff-/);
  if (isMobile) await page.getByRole('button', { name: 'Files' }).click();
  await openFile(page, /logo\.png/);
  await expect(page.locator('.no-patch')).toContainText('binary');
});

test('copies a share link', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await mockGitHub(page);
  await page.goto(SHARE_LINK);
  await page.getByRole('button', { name: 'Copy share link' }).click();
  await expect(page.getByRole('button', { name: 'Link copied' })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(page.url());
});

test('explains the rate limit and recovers', async ({ page }) => {
  const reset = Math.floor(Date.now() / 1000) + 600;
  const repository = await mockGitHub(page, {
    reply: replyWith(403, { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(reset) }),
  });
  await page.goto(SHARE_LINK);
  await expect(message(page)).toContainText('request limit is used up');
  await expect(message(page)).toContainText('in 10 minutes');
  await expect(linkField(page)).toHaveValue(PR_URL);
  await expect(message(page).getByRole('link', { name: 'Open it on GitHub' })).toBeVisible();

  delete repository.reply;
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(title(page)).toContainText('Retry failed uploads');
});

test('a private pull request asks for a token, which stays in this tab', async ({
  page,
  context,
}) => {
  const seen: string[] = [];
  const logs: string[] = [];
  page.on('console', (entry) => logs.push(entry.text()));
  const repository = await mockGitHub(page, {
    reply: async (route) => {
      const { authorization } = await route.request().allHeaders();
      if (route.request().method() !== 'OPTIONS') seen.push(authorization ?? '');
      if (authorization !== `Bearer ${TOKEN}`) return replyWith(404)(route);
      delete repository.reply;
      return route.fulfill({ json: pull(), headers: CORS });
    },
  });
  await page.goto(SHARE_LINK);
  await expect(message(page)).toContainText('or it is private');
  await expect(message(page)).toBeFocused();

  await tokenField(page).fill('nope');
  await page.getByRole('button', { name: 'Use token' }).click();
  await expect(page.locator('#token-status')).toContainText('doesn’t look like a GitHub token');
  await expect(tokenField(page)).toHaveValue('');

  await tokenField(page).fill(TOKEN);
  await page.getByRole('button', { name: 'Use token' }).click();
  await expect(title(page)).toContainText('Retry failed uploads');
  expect(seen).toEqual(['', `Bearer ${TOKEN}`]);

  await page.keyboard.press('x');
  await page.keyboard.press('x');
  expect(page.url()).not.toContain(TOKEN);
  expect(await page.content()).not.toContain(TOKEN);
  expect(await page.evaluate(() => JSON.stringify({ ...localStorage }))).not.toContain(TOKEN);
  expect(logs.join()).not.toContain(TOKEN);
  const otherTab = await context.newPage();
  await otherTab.goto('./');
  expect(await otherTab.evaluate(() => sessionStorage.length)).toBe(0);

  await page.getByRole('button', { name: 'Pull Request Palace' }).click();
  await page.getByText('Access token for private').click();
  await page.getByRole('button', { name: 'Clear token' }).click();
  await expect(page.locator('#token-status')).toContainText('cleared');
  expect(await page.evaluate(() => sessionStorage.length)).toBe(0);
});

test('saving a token keeps a link that was corrected in the meantime', async ({ page }) => {
  await mockGitHub(page, { reply: replyWith(404) });
  await page.goto(SHARE_LINK);
  await expect(message(page)).toContainText('not found');
  await linkField(page).fill('octo-org/uploader#8');
  await tokenField(page).fill(TOKEN);
  await page.getByRole('button', { name: 'Use token' }).click();
  await expect(page.locator('#token-status')).toContainText('in use');
  await expect(linkField(page)).toHaveValue('octo-org/uploader#8');
});

test('explains a lost connection, and the demo still works', async ({ page }) => {
  await mockGitHub(page, { reply: (route) => route.abort() });
  await page.goto(SHARE_LINK);
  await expect(message(page)).toContainText('couldn’t be reached');
  await page.getByRole('button', { name: 'Try the demo' }).click();
  await expect(title(page)).toContainText('Save notes offline');
});

test('loading can be cancelled, and a late answer changes nothing', async ({ page }) => {
  let answer = () => {};
  const wait = new Promise<void>((resolve) => (answer = resolve));
  await mockGitHub(page, {
    reply: async (route) => {
      await wait;
      await route.fulfill({ json: pull(), headers: CORS }).catch(() => {});
    },
  });
  await page.goto(SHARE_LINK);
  await expect(title(page)).toHaveText('Opening octo-org/uploader#7');
  await page.getByRole('button', { name: 'Cancel' }).click();
  answer();
  await expect(linkField(page)).toBeVisible();
  await page.waitForTimeout(200);
  await expect(linkField(page)).toBeVisible();
});

test('a page of errors and comments fits a narrow phone', async ({ page, isMobile }) => {
  test.skip(!isMobile);
  await page.setViewportSize({ width: 320, height: 640 });
  const overflow = () =>
    page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
  const repository = await mockGitHub(page, { reply: replyWith(404) });
  await page.goto(SHARE_LINK);
  await expect(message(page)).toContainText('not found');
  expect(await overflow()).toBe(0);
  delete repository.reply;
  await page.getByRole('button', { name: 'Try again' }).tap();
  await openFile(page, /upload\.ts/);
  await expect(page.locator('.stage .thread').first()).toBeVisible();
  expect(await overflow()).toBe(0);
});

test('stays usable with 3,000 files and warns about the rest', async ({ page, isMobile }) => {
  test.skip(isMobile);
  const many = Array.from({ length: 3000 }, (_, i) =>
    fileResponse({ filename: `src/area-${i % 20}/file-${i}.ts` }),
  );
  await mockGitHub(page, { files: many, pull: pull({ changed_files: 3400 }) });
  await page.goto(SHARE_LINK);
  await expect(page.locator('.about .notice')).toContainText('The other 400 are missing');
  const slowest = await page.evaluate(async () => {
    let longest = 0;
    for (const key of ['j', 'x', 'n', 'x', 'u']) {
      const start = performance.now();
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
      await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve)));
      longest = Math.max(longest, performance.now() - start);
    }
    return longest;
  });
  expect(slowest).toBeLessThan(1000);
});

test('shows the start of a huge hunk first', async ({ page }) => {
  const lines = Array.from({ length: 4000 }, (_, i) => `+line ${i + 1}`);
  const patch = `@@ -0,0 +1,4000 @@\n${lines.join('\n')}`;
  await mockGitHub(page, {
    files: [fileResponse({ status: 'added', additions: 4000, deletions: 0, patch })],
    comments: [comment(1, { line: 3500 })],
  });
  await page.goto(SHARE_LINK);
  await openFile(page, /upload\.ts/);
  await expect(page.locator('.line')).toHaveCount(3000);
  await expect(page.locator('.file-threads')).toContainText('On line 3500');
  await page.getByRole('button', { name: 'Show the other 1000 lines of this hunk' }).click();
  await expect(page.locator('.line')).toHaveCount(4000);
  await expect(page.locator('.thread-row')).toContainText('On line 3500');
  await expect(page.locator('.file-threads')).toHaveCount(0);
});
