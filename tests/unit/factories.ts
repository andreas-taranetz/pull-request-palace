import type { ChangeSet, FileChange } from '../../src/core/model';
import { parsePatch } from '../../src/core/patch';

/** Creates a file with one single-line hunk per entry in `contents`. */
export function file(path: string, contents: string[] = ['x']): FileChange {
  const patch = contents.map((text, i) => `@@ -${i * 10},0 +${i * 11 + 1},1 @@\n+${text}`);
  return {
    path,
    status: 'modified',
    additions: contents.length,
    deletions: 0,
    hunks: parsePatch(patch.join('\n')),
  };
}

export function changeSet(files: FileChange[], headSha = 'sha-1'): ChangeSet {
  return {
    id: 'test:1',
    reference: 'test#1',
    title: 'Test',
    description: '',
    author: { name: 'tester' },
    baseBranch: 'main',
    headBranch: 'topic',
    headSha,
    state: 'open',
    files,
    threads: [],
    checks: [],
  };
}
