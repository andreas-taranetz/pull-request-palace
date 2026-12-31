import { describe, expect, it } from 'vitest';
import { groupFiles } from '../../src/core/grouping';
import { demoProvider } from '../../src/providers/demo';

const demo = await demoProvider.load();

describe('demo pull request', () => {
  it('covers every group, every common status, and files without a diff', () => {
    expect(demo.files.length).toBeGreaterThanOrEqual(15);
    expect(demo.files.length).toBeLessThanOrEqual(30);
    const kinds = new Set(groupFiles(demo.files).map((group) => group.kind));
    expect(kinds).toEqual(new Set(['source', 'tests', 'docs', 'config', 'generated']));
    const statuses = new Set(demo.files.map((file) => file.status));
    expect(statuses).toEqual(new Set(['added', 'modified', 'removed', 'renamed']));
    expect(new Set(demo.files.map((file) => file.noPatchReason))).toContain('binary');
    expect(demo.files.filter((file) => file.hunks.length > 1).length).toBeGreaterThan(5);
  });

  it.each(demo.files.map((file) => [file.path, file] as const))(
    'has consistent hunk headers in %s',
    (_, file) => {
      let oldEnd = 0;
      let newEnd = 0;
      for (const hunk of file.hunks) {
        expect(hunk.lines.filter((line) => line.kind !== 'addition')).toHaveLength(hunk.oldLines);
        expect(hunk.lines.filter((line) => line.kind !== 'deletion')).toHaveLength(hunk.newLines);
        expect(hunk.oldStart).toBeGreaterThanOrEqual(oldEnd);
        expect(hunk.newStart).toBeGreaterThanOrEqual(newEnd);
        oldEnd = hunk.oldStart + hunk.oldLines;
        newEnd = hunk.newStart + hunk.newLines;
      }
    },
  );
});
