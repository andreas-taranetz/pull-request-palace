import type { FileGroup } from '../core/grouping';
import type { ReviewState } from '../core/review';
import { STATUS_LABELS } from './diff';
import { h, plural } from './dom';

export interface FileListView {
  element: HTMLElement;
  update(currentPath: string): void;
  /** Expands the file's group if needed and scrolls its entry into view. */
  reveal(path: string): void;
  focus(path: string): void;
}

const STATUS_LETTERS = {
  added: 'A',
  modified: 'M',
  removed: 'D',
  renamed: 'R',
  copied: 'C',
  changed: 'M',
} as const;

export function createFileList(
  groups: FileGroup[],
  review: ReviewState,
  threadCount: (path: string) => number,
  onSelect: (path: string) => void,
): FileListView {
  const entries = new Map<
    string,
    { button: HTMLButtonElement; count: HTMLElement; reviewed: number | null }
  >();
  let currentEntry: HTMLButtonElement | undefined;
  const groupViews = groups.map((group) => {
    const count = h('span', { className: 'group-count' });
    const list = h(
      'ul',
      {},
      ...group.files.map((file) => {
        const slash = file.path.lastIndexOf('/') + 1;
        const fileCount = h('span', { className: 'entry-count' });
        const threads = threadCount(file.path);
        const button = h(
          'button',
          {
            type: 'button',
            className: 'file-entry',
            title: file.path,
            onclick: () => onSelect(file.path),
          },
          h(
            'span',
            {
              className: `status-letter status--${file.status}`,
              title: STATUS_LABELS[file.status],
            },
            h('span', { attrs: { 'aria-hidden': 'true' } }, STATUS_LETTERS[file.status]),
            h('span', { className: 'visually-hidden' }, `${STATUS_LABELS[file.status]} `),
          ),
          h(
            'span',
            { className: 'entry-path' },
            h('span', { className: 'entry-name' }, file.path.slice(slash)),
            slash > 0 && h('span', { className: 'entry-directory' }, file.path.slice(0, slash)),
            threads > 0 &&
              h('span', { className: 'entry-threads' }, plural(threads, 'comment thread')),
          ),
          fileCount,
        );
        entries.set(file.path, { button, count: fileCount, reviewed: null });
        return h('li', {}, button);
      }),
    );
    const details = h(
      'details',
      { className: 'group', open: !group.collapsedByDefault },
      h('summary', {}, h('span', { className: 'group-label' }, group.label), count),
      list,
    );
    return { group, details, count };
  });

  return {
    element: h(
      'nav',
      { className: 'file-list', attrs: { 'aria-label': 'Changed files' } },
      ...groupViews.map(({ details }) => details),
    ),
    update(currentPath) {
      currentEntry?.removeAttribute('aria-current');
      currentEntry = entries.get(currentPath)?.button;
      currentEntry?.setAttribute('aria-current', 'true');
      for (const [path, entry] of entries) {
        const reviewed = review.reviewedCount(path);
        // Redrawing thousands of unchanged entries on every key press would be slow.
        if (reviewed === entry.reviewed) continue;
        entry.reviewed = reviewed;
        const { button, count } = entry;
        const total = review.unitCount(path);
        const done = reviewed === total;
        button.classList.toggle('is-reviewed', done);
        count.replaceChildren(
          h('span', { attrs: { 'aria-hidden': 'true' } }, done ? '✓' : `${reviewed}/${total}`),
          h(
            'span',
            { className: 'visually-hidden' },
            done ? ' reviewed' : ` ${reviewed} of ${total} hunks reviewed`,
          ),
        );
      }
      for (const { group, count } of groupViews) {
        const done = group.files.filter((file) => review.isFileReviewed(file.path)).length;
        count.textContent = `${done}/${group.files.length}`;
        count.setAttribute('aria-label', `${done} of ${group.files.length} files reviewed`);
      }
    },
    reveal(path) {
      const entry = entries.get(path)?.button;
      const details = entry?.closest('details');
      if (details) details.open = true;
      entry?.scrollIntoView({ block: 'nearest' });
    },
    focus(path) {
      entries.get(path)?.button.focus();
    },
  };
}
