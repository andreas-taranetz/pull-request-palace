import { expect, test, type Page } from '@playwright/test';

const openDemo = async (page: Page): Promise<void> => {
  await page.goto('./');
  await page.getByRole('button', { name: 'Try the demo' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Save notes offline');
};
const currentHunk = (page: Page) => page.locator('.hunk[aria-current]');
const fileHeading = (page: Page) => page.locator('.file-header h2');
const progress = (page: Page) => page.locator('.progress-text');

test.beforeEach(({ page }) => {
  page.on('pageerror', (error) => {
    throw error;
  });
});

test('loads only its own files and sets no cookies', async ({ page, context, baseURL }) => {
  const requests: string[] = [];
  page.on('request', (request) => requests.push(request.url()));
  await openDemo(page);
  expect(requests.length).toBeGreaterThan(0);
  expect(requests.filter((url) => !url.startsWith(baseURL!))).toEqual([]);
  expect(await context.cookies()).toEqual([]);
});

test('the whole demo can be reviewed offline', async ({ page, context }) => {
  await page.goto('./');
  await page.waitForLoadState('networkidle');
  await context.setOffline(true);
  const requests: string[] = [];
  page.on('request', (request) => requests.push(request.url()));

  await page.getByRole('button', { name: 'Try the demo' }).click();
  const total = Number(/of (\d+) hunks/.exec((await progress(page).textContent()) ?? '')?.[1]);
  expect(total).toBeGreaterThan(30);
  await page.keyboard.press('u');
  for (let i = 0; i < total; i++) {
    await page.keyboard.press('x');
    await page.keyboard.press('j');
  }
  await expect(progress(page)).toHaveText(`${total} of ${total} hunks, 26 of 26 files reviewed`);
  expect(requests).toEqual([]);
});

test('explains invalid links and recognises valid ones', async ({ page }) => {
  await page.goto('./');
  const input = page.getByRole('textbox', { name: 'GitHub pull request' });
  await input.fill('https://github.com/owner/repo/issues/1');
  await input.press('Enter');
  await expect(page.getByRole('status')).toContainText('isn’t a pull request');
  await expect(input).toBeFocused();

  await input.fill('owner/repo#7');
  await page.getByRole('button', { name: 'Step inside' }).click();
  await expect(page.getByRole('status')).toContainText('isn’t built yet');
  await expect(page.getByRole('link', { name: 'Open it on GitHub' })).toHaveAttribute(
    'href',
    'https://github.com/owner/repo/pull/7',
  );
});

test('reads share links', async ({ page }) => {
  await page.goto(`./?pr=${encodeURIComponent('https://github.com/owner/repo/pull/7')}`);
  await expect(page.getByRole('status')).toContainText('owner/repo#7');
  await page.goto('./?pr=nonsense');
  await expect(page.getByRole('status')).toContainText('doesn’t look like a pull request');
});

test('keyboard shortcuts navigate, check off without advancing, and show help', async ({
  page,
}) => {
  await openDemo(page);
  const start = await fileHeading(page).textContent();
  await page.keyboard.press('n');
  await expect(fileHeading(page)).toHaveText('src/api/client.ts');
  await page.keyboard.press('j');
  await expect(currentHunk(page)).toHaveAccessibleName('Hunk 2 of 3');

  await page.keyboard.press('x');
  await expect(currentHunk(page)).toHaveAccessibleName('Hunk 2 of 3');
  await expect(currentHunk(page).getByRole('checkbox')).toBeChecked();
  await page.keyboard.press('x');
  await expect(currentHunk(page).getByRole('checkbox')).not.toBeChecked();

  await page.keyboard.press('k');
  await expect(currentHunk(page)).toHaveAccessibleName('Hunk 1 of 3');
  await page.keyboard.press('p');
  await expect(fileHeading(page)).toHaveText(start!);

  await page.keyboard.press('x');
  await page.keyboard.press('u');
  await expect(currentHunk(page).getByRole('checkbox')).not.toBeChecked();

  await page.keyboard.press('?');
  const help = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
  await expect(help).toBeVisible();
  const before = await progress(page).textContent();
  await page.keyboard.press('x');
  await expect(progress(page)).toHaveText(before!);
  await page.keyboard.press('Escape');
  await expect(help).toBeHidden();
});

test('typing in the link field never triggers a shortcut', async ({ page }) => {
  await openDemo(page);
  await page.goBack();
  const input = page.getByRole('textbox', { name: 'GitHub pull request' });
  await input.pressSequentially('jx?u');
  await expect(input).toHaveValue('jx?u');
});

test('file and hunk checkboxes stay in sync and survive a reload', async ({ page }) => {
  await openDemo(page);
  await page.keyboard.press('n');
  const wholeFile = page.getByRole('checkbox', { name: 'File reviewed' });
  const hunks = page.getByRole('checkbox', { name: 'Reviewed', exact: true });
  await wholeFile.check();
  for (const hunk of await hunks.all()) await expect(hunk).toBeChecked();
  await hunks.first().uncheck();
  await expect(wholeFile).not.toBeChecked();
  await hunks.first().check();
  await expect(wholeFile).toBeChecked();

  const before = await progress(page).textContent();
  await page.reload();
  await expect(progress(page)).toHaveText(before!);
});

test('the checkbox of a hunk that is not selected works on the first click', async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile);
  await openDemo(page);
  await page.keyboard.press('n');
  await expect(currentHunk(page)).toHaveAccessibleName('Hunk 1 of 3');
  const second = page.getByRole('checkbox', { name: 'Reviewed', exact: true }).nth(1);
  await second.click();
  await expect(second).toBeChecked();
  await expect(currentHunk(page)).toHaveAccessibleName('Hunk 2 of 3');
  await expect(progress(page)).toContainText(/^1 of/);
});

test('generated files start collapsed and open when navigation reaches them', async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, 'The file list and the diff are separate panes on a phone.');
  await openDemo(page);
  const lockfile = page.getByRole('button', { name: /package-lock\.json/ });
  await expect(lockfile).toBeHidden();
  for (let i = 0; i < 24; i++) await page.keyboard.press('n');
  await expect(lockfile).toBeVisible();
  await expect(lockfile).toHaveAttribute('aria-current', 'true');
  // Only the panes scroll; the header with the progress bar must stay on screen.
  await expect(progress(page)).toBeInViewport();
});

test('works by touch in portrait and landscape without sideways scrolling', async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile);
  for (const viewport of [
    { width: 320, height: 640 },
    { width: 740, height: 360 },
  ]) {
    await page.setViewportSize(viewport);
    await openDemo(page);
    await page.getByRole('button', { name: /worker\.ts/ }).tap();
    await expect(fileHeading(page)).toHaveText('src/sync/worker.ts');
    await page.getByRole('button', { name: 'Next', exact: true }).tap();
    await expect(currentHunk(page)).toHaveAccessibleName('Hunk 2 of 4');
    await page.getByRole('button', { name: 'Mark reviewed' }).tap();
    await expect(currentHunk(page).getByRole('checkbox')).toBeChecked();
    await page.getByRole('button', { name: 'Reviewed ✓' }).tap();

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBe(0);
    await page.getByRole('button', { name: 'Files' }).tap();
    await expect(page.getByRole('button', { name: /worker\.ts/ })).toBeFocused();
  }
});

test('reopening the current file from the list keeps the place in the diff', async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile);
  await openDemo(page);
  const entry = page.getByRole('button', { name: /worker\.ts/ });
  await entry.tap();
  await page.getByRole('button', { name: 'Next', exact: true }).tap();
  const stage = page.locator('.stage');
  const scrolled = await stage.evaluate((element) => {
    element.scrollBy(0, 150);
    return element.scrollTop;
  });
  expect(scrolled).toBeGreaterThan(150);

  await page.getByRole('button', { name: 'Files' }).tap();
  await entry.tap();
  await expect(currentHunk(page)).toHaveAccessibleName('Hunk 2 of 4');
  expect(await stage.evaluate((element) => element.scrollTop)).toBe(scrolled);
});

test('marks the hunk on screen after scrolling away from the selected one', async ({ page }) => {
  await openDemo(page);
  await page.getByRole('button', { name: /worker\.ts/ }).click();
  await expect(currentHunk(page)).toHaveAccessibleName('Hunk 1 of 4');
  await page.locator('.stage').evaluate((element) => element.scrollTo(0, element.scrollHeight));
  await expect(currentHunk(page)).not.toHaveAccessibleName('Hunk 1 of 4');
  await page.getByRole('button', { name: 'Mark reviewed' }).click();
  await expect(currentHunk(page)).toBeInViewport();
  await expect(currentHunk(page).getByRole('checkbox')).toBeChecked();
  await expect(
    page.getByRole('checkbox', { name: 'Reviewed', exact: true }).first(),
  ).not.toBeChecked();
});

test('x opens a hunk hidden behind the file list instead of marking it', async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile);
  await openDemo(page);
  await page.keyboard.press('x');
  await expect(currentHunk(page)).toBeInViewport();
  await expect(progress(page)).toContainText(/^0 of/);
  await page.keyboard.press('x');
  await expect(progress(page)).toContainText(/^1 of/);
});

test('a narrow phone shows whole button labels and no hunk under the file header', async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile);
  await page.setViewportSize({ width: 320, height: 640 });
  await openDemo(page);
  await page.getByRole('button', { name: /database\.ts/ }).tap();
  const covered = await page.evaluate(() => {
    const header = document.querySelector('.file-header')!.getBoundingClientRect();
    return header.bottom - document.querySelector('.hunk')!.getBoundingClientRect().top;
  });
  expect(covered).toBeLessThanOrEqual(0);
  for (const button of await page.locator('.actions .button:visible').all()) {
    const cut = await button.evaluate((element) => element.scrollWidth - element.clientWidth);
    expect(cut, (await button.textContent())!).toBeLessThanOrEqual(0);
  }
});

test('copied code keeps blank lines', async ({ page, isMobile }) => {
  test.skip(isMobile);
  await openDemo(page);
  await page.getByRole('button', { name: /worker\.ts/ }).click();
  const { copied, shown } = await page
    .locator('.lines')
    .first()
    .evaluate((table) => {
      getSelection()!.selectAllChildren(table);
      const lines = [...table.querySelectorAll('.line-text')].map((cell) =>
        [...cell.childNodes]
          .filter((node) => node.nodeType === Node.TEXT_NODE)
          .map((node) => node.textContent)
          .join(''),
      );
      return { copied: getSelection()!.toString(), shown: lines };
    });
  const code = shown.join('\n').trim();
  expect(code).toContain('\n\n');
  expect(copied.trim()).toBe(code);
});

test('copied code leaves out labels for screen readers', async ({ page, isMobile }) => {
  test.skip(isMobile);
  await openDemo(page);
  await page.getByRole('button', { name: /worker\.ts/ }).click();
  const copied = await page.locator('.file').evaluate((element) => {
    getSelection()!.selectAllChildren(element);
    return getSelection()!.toString();
  });
  expect(copied).toContain('import');
  expect(copied).not.toMatch(/Added:|Deleted:/);
});

test('every diff line shows a line number on a phone', async ({ page, isMobile }) => {
  test.skip(!isMobile);
  await openDemo(page);
  await page.getByRole('button', { name: /worker\.ts/ }).tap();
  for (const kind of ['context', 'addition', 'deletion']) {
    const numbers = page.locator(`.line--${kind}`).first().locator('.line-number:visible');
    await expect(numbers).toHaveCount(1);
    await expect(numbers).toHaveAttribute('data-number', /^\d+$/);
  }
});

test('can be used with Tab and Enter only', async ({ page, isMobile }) => {
  test.skip(isMobile);
  await page.goto('./');
  const tabTo = async (name: RegExp) => {
    const target = page.getByRole('button', { name });
    for (let i = 0; i < 40; i++) {
      await page.keyboard.press('Tab');
      if (await target.evaluate((element) => element === document.activeElement)) return;
    }
    throw new Error(`Could not reach ${name} with Tab`);
  };
  await tabTo(/Try the demo/);
  await page.keyboard.press('Enter');
  await tabTo(/Added queue\.ts/);
  await page.keyboard.press('Enter');
  await expect(fileHeading(page)).toHaveText('src/sync/queue.ts');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Space');
  await expect(currentHunk(page).getByRole('checkbox')).toBeChecked();
});
