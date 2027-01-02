import { describe, expect, it } from 'vitest';
import { firstUnreviewed, moveFile, moveHunk } from '../../src/core/navigation';
import { ReviewState, type ReviewStorage } from '../../src/core/review';
import { changeSet, file } from './factories';

function memoryStorage(): ReviewStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
  };
}

const binary = (contentId?: string) => ({
  ...file('logo.png', []),
  noPatchReason: 'binary' as const,
  ...(contentId ? { contentId } : {}),
});

describe('ReviewState', () => {
  it('completes a file with its last hunk and reopens it when one is unchecked', () => {
    const review = new ReviewState(changeSet([file('a.ts', ['1', '2'])]));
    review.setReviewed('a.ts', 0, true);
    expect(review.isFileReviewed('a.ts')).toBe(false);
    review.setReviewed('a.ts', 1, true);
    expect(review.isFileReviewed('a.ts')).toBe(true);
    review.setReviewed('a.ts', 0, false);
    expect(review.isFileReviewed('a.ts')).toBe(false);
    expect(review.isReviewed('a.ts', 1)).toBe(true);
  });

  it('checks and clears all hunks of a file at once', () => {
    const review = new ReviewState(changeSet([file('a.ts', ['1', '2'])]));
    review.setFileReviewed('a.ts', true);
    expect(review.reviewedCount('a.ts')).toBe(2);
    review.setFileReviewed('a.ts', false);
    expect(review.reviewedCount('a.ts')).toBe(0);
  });

  it('counts a file without hunks as one unit', () => {
    const review = new ReviewState(changeSet([file('a.ts', ['1', '2']), binary()]));
    review.setReviewed('logo.png', 0, true);
    expect(review.progress()).toEqual({
      reviewedHunks: 1,
      totalHunks: 3,
      reviewedFiles: 1,
      totalFiles: 2,
    });
  });

  it('restores progress and reopens only what a push changed', () => {
    const storage = memoryStorage();
    const before = new ReviewState(
      changeSet([file('a.ts', ['1', '2']), binary('blob-1')], 'sha-1'),
      storage,
    );
    before.setFileReviewed('a.ts', true);
    before.setReviewed('logo.png', 0, true);

    const pushed = [file('a.ts', ['1', 'changed']), binary('blob-2')];
    const after = new ReviewState(changeSet(pushed, 'sha-2'), storage);
    expect(after.isReviewed('a.ts', 0)).toBe(true);
    expect(after.isReviewed('a.ts', 1)).toBe(false);
    expect(after.isFileReviewed('logo.png')).toBe(false);
  });

  it('keeps progress saved by another tab', () => {
    const storage = memoryStorage();
    const files = changeSet([file('a.ts', ['1', '2']), file('b.ts')]);
    const first = new ReviewState(files, storage);
    const second = new ReviewState(files, storage);
    first.setReviewed('a.ts', 0, true);
    second.setFileReviewed('b.ts', true);
    first.setReviewed('a.ts', 1, true);
    second.setReviewed('a.ts', 0, false);

    const reopened = new ReviewState(files, storage);
    expect(reopened.isReviewed('a.ts', 0)).toBe(false);
    expect(reopened.isReviewed('a.ts', 1)).toBe(true);
    expect(reopened.isFileReviewed('b.ts')).toBe(true);
  });

  it.each(['not json', 'null', '{"reviewed":{"a.ts":5}}', '{"reviewed":[]}'])(
    'ignores damaged stored data: %s',
    (value) => {
      const storage = { getItem: () => value, setItem: () => {} };
      const review = new ReviewState(changeSet([file('a.ts')]), storage);
      expect(review.reviewedCount('a.ts')).toBe(0);
    },
  );

  it('replaces damaged stored data on the next change', () => {
    const storage = memoryStorage();
    const files = changeSet([file('a.ts')]);
    new ReviewState(files, storage).setReviewed('a.ts', 0, true);
    for (const key of storage.data.keys()) storage.data.set(key, '{');
    new ReviewState(files, storage).setReviewed('a.ts', 0, true);
    expect(new ReviewState(files, storage).isReviewed('a.ts', 0)).toBe(true);
  });

  it('saves files named like built-in properties', () => {
    const storage = memoryStorage();
    const files = changeSet(['constructor', '__proto__', 'a.ts'].map((path) => file(path)));
    const review = new ReviewState(files, storage);
    for (const { path } of files.files) review.setReviewed(path, 0, true);
    expect(new ReviewState(files, storage).progress().reviewedFiles).toBe(3);
  });

  it('keeps marks made on a newer revision when a tab with the old one saves', () => {
    const storage = memoryStorage();
    const old = new ReviewState(changeSet([file('a.ts', ['1', 'old'])]), storage);
    const pushed = changeSet([file('a.ts', ['1', 'new']), file('b.ts')], 'sha-2');
    const newer = new ReviewState(pushed, storage);
    newer.setReviewed('a.ts', 1, true);
    newer.setReviewed('b.ts', 0, true);
    old.setReviewed('a.ts', 0, true);
    old.setReviewed('a.ts', 0, false);
    const reopened = new ReviewState(pushed, storage);
    expect([0, 1].map((hunk) => reopened.isReviewed('a.ts', hunk))).toEqual([false, true]);
    expect(reopened.isReviewed('b.ts', 0)).toBe(true);
  });

  it('keeps working when storage is full', () => {
    const storage = {
      getItem: () => null,
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
    };
    const review = new ReviewState(changeSet([file('a.ts', ['1', '2'])]), storage);
    review.setReviewed('a.ts', 0, true);
    review.setReviewed('a.ts', 1, true);
    expect(review.isFileReviewed('a.ts')).toBe(true);
  });
});

describe('navigation', () => {
  const files = [file('a.ts', ['1', '2']), binary(), file('b.ts')];

  it('steps through hunks across files and stops at the ends', () => {
    expect(moveHunk(files, { path: 'a.ts', hunk: 0 }, 1)).toEqual({ path: 'a.ts', hunk: 1 });
    expect(moveHunk(files, { path: 'a.ts', hunk: 1 }, 1)).toEqual({ path: 'logo.png', hunk: 0 });
    expect(moveHunk(files, { path: 'logo.png', hunk: 0 }, -1)).toEqual({ path: 'a.ts', hunk: 1 });
    expect(moveHunk(files, { path: 'a.ts', hunk: 0 }, -1)).toBeNull();
    expect(moveHunk(files, { path: 'b.ts', hunk: 0 }, 1)).toBeNull();
  });

  it('steps through files', () => {
    expect(moveFile(files, { path: 'a.ts', hunk: 1 }, 1)).toEqual({ path: 'logo.png', hunk: 0 });
    expect(moveFile(files, { path: 'a.ts', hunk: 1 }, -1)).toBeNull();
    expect(moveFile(files, { path: 'b.ts', hunk: 0 }, 1)).toBeNull();
  });

  it('finds the first unreviewed hunk', () => {
    const review = new ReviewState(changeSet(files));
    review.setReviewed('a.ts', 0, true);
    expect(firstUnreviewed(files, review)).toEqual({ path: 'a.ts', hunk: 1 });
    for (const { path } of files) review.setFileReviewed(path, true);
    expect(firstUnreviewed(files, review)).toBeNull();
  });
});
