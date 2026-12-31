import type { FileChange } from './model';

export type GroupKind = 'source' | 'tests' | 'docs' | 'config' | 'generated';

export interface FileGroup {
  id: string;
  kind: GroupKind;
  label: string;
  collapsedByDefault: boolean;
  files: FileChange[];
}

const LOCKFILES = new Set([
  'package-lock.json',
  'npm-shrinkwrap.json',
  'pnpm-lock.yaml',
  'yarn.lock',
  'bun.lock',
  'bun.lockb',
  'composer.lock',
  'cargo.lock',
  'gemfile.lock',
  'poetry.lock',
  'uv.lock',
  'go.sum',
]);

const GENERATED =
  /(^|\/)(dist|vendor|generated|__generated__|__snapshots__)\/|\.(generated|gen|min)\.[^/]+$|\.snap$/i;
const TESTS =
  /(^|\/)(tests?|__tests__|specs?|e2e|cypress)\/|\.(test|spec)\.[^/]+$|(^|\/)test_[^/]+\.py$|_test\.(go|py)$/i;
const DOCS = /(^|\/)docs?\/|\.(md|mdx|rst|adoc)$|(^|\/)(license|changelog|authors)(\.[^/]+)?$/i;
const CONFIG_NAMES =
  /(^|\/)(package\.json|tsconfig[^/]*\.json|dockerfile[^/]*|makefile|go\.mod|cargo\.toml|pyproject\.toml|[^/]+\.config\.[^/]+)$/i;
const CONFIG_ROOT = /^\.[^/]+(\/|$)|^[^/]+\.(ya?ml|toml|ini|json)$/i;
const SOURCE_ROOTS = new Set(['src', 'lib', 'app']);
const WORKSPACE_ROOTS = new Set(['packages', 'apps', 'crates', 'services']);

export function classify(path: string): GroupKind {
  const name = path.slice(path.lastIndexOf('/') + 1).toLowerCase();
  if (LOCKFILES.has(name) || GENERATED.test(path)) return 'generated';
  if (TESTS.test(path)) return 'tests';
  if (CONFIG_NAMES.test(path) || CONFIG_ROOT.test(path)) return 'config';
  if (DOCS.test(path)) return 'docs';
  return 'source';
}

/** The top-level area a source file belongs to: `src/api/client.ts` is in `api`. */
export function sourceArea(path: string): string {
  const directories = path.split('/').slice(0, -1);
  const [first, second] = directories;
  if (!first) return 'root';
  if (second && WORKSPACE_ROOTS.has(first)) return `${first}/${second}`;
  if (second && SOURCE_ROOTS.has(first)) return second;
  return first;
}

const LABELS: Record<Exclude<GroupKind, 'source'>, string> = {
  tests: 'Tests',
  docs: 'Documentation',
  config: 'Configuration & CI',
  generated: 'Generated & lockfiles',
};
const ORDER: GroupKind[] = ['source', 'tests', 'docs', 'config', 'generated'];

/** Groups files deterministically: source areas first, generated files last. */
export function groupFiles(files: readonly FileChange[]): FileGroup[] {
  const groups = new Map<string, FileGroup>();
  for (const file of files) {
    const kind = classify(file.path);
    const area = kind === 'source' ? sourceArea(file.path) : '';
    const id = kind === 'source' ? `source:${area}` : kind;
    let group = groups.get(id);
    if (!group) {
      const label = kind === 'source' ? area : LABELS[kind];
      group = { id, kind, label, collapsedByDefault: kind === 'generated', files: [] };
      groups.set(id, group);
    }
    group.files.push(file);
  }

  const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
  for (const group of groups.values()) group.files.sort((a, b) => compare(a.path, b.path));
  return [...groups.values()].sort(
    (a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind) || compare(a.label, b.label),
  );
}
