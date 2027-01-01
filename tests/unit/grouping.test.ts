import { describe, expect, it } from 'vitest';
import { classify, groupFiles, sourceArea } from '../../src/core/grouping';
import { file } from './factories';

describe('classify', () => {
  it.each([
    ['src/api/client.ts', 'source'],
    ['src/config/limits.json', 'source'],
    ['src/latest/index.ts', 'source'],
    ['src/api/client.test.ts', 'tests'],
    ['tests/fixtures/data.json', 'tests'],
    ['pkg/server_test.go', 'tests'],
    ['README.md', 'docs'],
    ['docs/images/flow.png', 'docs'],
    ['LICENSE', 'docs'],
    ['.github/workflows/ci.yml', 'config'],
    ['.github/CONTRIBUTING.md', 'config'],
    ['packages/web/package.json', 'config'],
    ['vite.config.ts', 'config'],
    ['.gitignore', 'config'],
    ['package-lock.json', 'generated'],
    ['Cargo.lock', 'generated'],
    ['src/api/schema.generated.ts', 'generated'],
    ['tests/__snapshots__/a.snap', 'generated'],
  ])('puts %s in %s', (path, kind) => {
    expect(classify(path)).toBe(kind);
  });
});

describe('sourceArea', () => {
  it.each([
    ['src/api/deep/client.ts', 'api'],
    ['packages/web/src/index.ts', 'packages/web'],
    ['server/main.go', 'server'],
    ['src/main.ts', 'src'],
    ['main.go', 'root'],
  ])('maps %s to %s', (path, area) => {
    expect(sourceArea(path)).toBe(area);
  });
});

describe('groupFiles', () => {
  it('orders groups and files independently of input order', () => {
    const paths = [
      'yarn.lock',
      'README.md',
      'src/ui/b.ts',
      'a.test.ts',
      'src/api/x.ts',
      'src/ui/a.ts',
    ];
    const summarize = (input: string[]) =>
      groupFiles(input.map((path) => file(path))).map((group) => [
        group.label,
        group.files.map(({ path }) => path),
      ]);
    expect(summarize(paths)).toEqual([
      ['api', ['src/api/x.ts']],
      ['ui', ['src/ui/a.ts', 'src/ui/b.ts']],
      ['Tests', ['a.test.ts']],
      ['Documentation', ['README.md']],
      ['Generated & lockfiles', ['yarn.lock']],
    ]);
    expect(summarize([...paths].reverse())).toEqual(summarize(paths));
  });

  it('collapses only generated files by default', () => {
    const groups = groupFiles([file('src/a.ts'), file('yarn.lock')]);
    expect(groups.map((group) => group.collapsedByDefault)).toEqual([false, true]);
  });
});
