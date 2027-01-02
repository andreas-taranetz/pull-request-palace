import { describe, expect, it } from 'vitest';
import { parseGitDiff, parsePatch } from '../../src/core/patch';

describe('parsePatch', () => {
  it('numbers lines on both sides', () => {
    const [hunk] = parsePatch('@@ -10,3 +10,3 @@ function f() {\n a\n-b\n+c\n d');
    expect(hunk).toMatchObject({ oldStart: 10, newStart: 10, section: 'function f() {' });
    expect(hunk!.lines).toEqual([
      { kind: 'context', text: 'a', oldNumber: 10, newNumber: 10 },
      { kind: 'deletion', text: 'b', oldNumber: 11, newNumber: null },
      { kind: 'addition', text: 'c', oldNumber: null, newNumber: 11 },
      { kind: 'context', text: 'd', oldNumber: 12, newNumber: 12 },
    ]);
  });

  it('treats an omitted line count as one', () => {
    expect(parsePatch('@@ -1 +1 @@\n-a\n+b')[0]).toMatchObject({ oldLines: 1, newLines: 1 });
  });

  it('keeps content that looks like diff syntax', () => {
    const hunks = parsePatch('@@ -1,2 +1,2 @@\n--- a\n+++ b\n @@ -1 +1 @@');
    expect(hunks).toHaveLength(1);
    expect(hunks[0]!.lines.map((line) => line.text)).toEqual(['-- a', '++ b', '@@ -1 +1 @@']);
  });

  it('marks lines without a trailing newline', () => {
    const marker = '\\ No newline at end of file';
    const [hunk] = parsePatch(`@@ -1 +1 @@\n-a\n${marker}\n+b\n${marker}`);
    expect(hunk!.lines).toHaveLength(2);
    expect(hunk!.lines.every((line) => line.noNewlineAtEnd)).toBe(true);
  });

  it('handles CRLF', () => {
    const [hunk] = parsePatch('@@ -1 +1 @@\r\n-a\r\n+b\r\n');
    expect(hunk!.lines.map((line) => line.text)).toEqual(['a', 'b']);
  });

  it('gives a hunk the same fingerprint after it moves, and a new one after it changes', () => {
    const [before] = parsePatch('@@ -1,2 +1,2 @@\n a\n-b\n+c');
    const [moved] = parsePatch('@@ -91,2 +95,2 @@\n a\n-b\n+c');
    const [changed] = parsePatch('@@ -1,2 +1,2 @@\n a\n-b\n+d');
    expect(moved!.fingerprint).toBe(before!.fingerprint);
    expect(changed!.fingerprint).not.toBe(before!.fingerprint);
  });

  it('tells identical hunks in one file apart', () => {
    const [first, second] = parsePatch('@@ -1 +1 @@\n-a\n+b\n@@ -9 +9 @@\n-a\n+b');
    expect(first!.fingerprint).not.toBe(second!.fingerprint);
  });
});

it('gives a hunk a new fingerprint when only line endings change', () => {
  const [before] = parsePatch('@@ -1 +1 @@\n-a\n+b');
  const [after] = parsePatch('@@ -1 +1 @@\n-a\n+b\r');
  expect(after!.fingerprint).not.toBe(before!.fingerprint);
});

it('gives a hunk a new fingerprint when only the final newline changes', () => {
  const patch = '@@ -1 +1 @@\n-a\n+b';
  const [before] = parsePatch(patch);
  const [after] = parsePatch(`${patch}\n\\ No newline at end of file`);
  expect(after!.fingerprint).not.toBe(before!.fingerprint);
});

describe('parseGitDiff', () => {
  it('reads renames and binary files', () => {
    const files = parseGitDiff(
      [
        'diff --git a/old.ts b/new.ts',
        'similarity index 100%',
        'rename from old.ts',
        'rename to new.ts',
        'diff --git a/logo.png b/logo.png',
        'index 1111111..2222222 100644',
        'Binary files a/logo.png and b/logo.png differ',
        '',
      ].join('\n'),
    );
    expect(files).toMatchObject([
      { path: 'new.ts', previousPath: 'old.ts', status: 'renamed', noPatchReason: 'rename-only' },
      { path: 'logo.png', status: 'modified', noPatchReason: 'binary', contentId: '2222222' },
    ]);
  });
});
