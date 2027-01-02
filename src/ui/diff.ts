import type { DiffLine, FileChange, FileStatus, Hunk, ReviewThread } from '../core/model';
import type { ReviewState } from '../core/review';
import { externalLink, h, plural } from './dom';
import { createThread } from './threads';

export const STATUS_LABELS: Record<FileStatus, string> = {
  added: 'Added',
  modified: 'Modified',
  removed: 'Deleted',
  renamed: 'Renamed',
  copied: 'Copied',
  changed: 'Changed',
};

const NO_PATCH_MESSAGES: Record<NonNullable<FileChange['noPatchReason']>, string> = {
  binary: 'This is a binary file, so there is no text to compare.',
  'rename-only': 'The file was moved. None of its text changed.',
  empty: 'This file is empty.',
  'no-text-changes':
    'No text changed here. Either this is a binary file, or only its permissions changed.',
  'too-large': 'This diff is too large to be shown here.',
  unavailable: 'No diff is available for this file.',
};

const SIGNS: Record<DiffLine['kind'], string> = { context: ' ', addition: '+', deletion: '-' };
const SPOKEN: Record<DiffLine['kind'], string> = {
  context: '',
  addition: 'Added: ',
  deletion: 'Deleted: ',
};

function createLine(line: DiffLine): HTMLElement {
  const number = (value: number | null) =>
    h('td', { className: 'line-number', attrs: { 'data-number': value?.toString() ?? '' } });
  return h(
    'tr',
    { className: `line line--${line.kind}` },
    number(line.oldNumber),
    number(line.newNumber),
    h('td', { className: 'line-sign', attrs: { 'data-sign': SIGNS[line.kind] } }),
    h(
      'td',
      { className: 'line-text' },
      line.kind !== 'context' && h('span', { className: 'visually-hidden' }, SPOKEN[line.kind]),
      // Browsers drop empty cells from copied text, so a blank line needs content of its own.
      line.text || h('br'),
      !!line.noNewlineAtEnd &&
        h('span', { className: 'line-note' }, ' (no newline at end of file)'),
    ),
  );
}

const isAnchor = (line: DiffLine, { position }: ReviewThread): boolean =>
  position !== undefined &&
  (position.side === 'old' ? line.oldNumber : line.newNumber) === position.line;

/** More lines than this would make a phone stall, so a file shows the rest on request. */
const MAX_INITIAL_LINES = 3000;

/** About the height of a hunk header. With less than this on screen, a hunk counts as gone. */
const MIN_VISIBLE_PX = 48;

export interface FileDiffView {
  element: HTMLElement;
  /** Applies the current review state and marks the current hunk without rebuilding the diff. */
  update(currentHunk: number): void;
  /** The current hunk while it is on screen, otherwise the hunk that fills most of `viewport`. */
  hunkInView(currentHunk: number, viewport: DOMRect): number;
  focusHunk(index: number, options?: { scroll: boolean }): void;
}

interface FileDiffOptions {
  file: FileChange;
  threads: ReviewThread[];
  review: ReviewState;
  onSelect: (hunk: number) => void;
  onToggleHunk: (hunk: number, reviewed: boolean) => void;
  onToggleFile: (reviewed: boolean) => void;
}

export function createFileDiff(options: FileDiffOptions): FileDiffView {
  const { file, threads, review, onSelect, onToggleHunk, onToggleFile } = options;
  const total = review.unitCount(file.path);

  const fileCheckbox = h('input', {
    type: 'checkbox',
    onchange: () => onToggleFile(fileCheckbox.checked),
  });

  const unplaced = new Map(threads.map((thread) => [thread, createThread(thread)]));
  const createRows = (line: DiffLine): HTMLElement[] => {
    const anchored = [...unplaced].filter(([thread]) => isAnchor(line, thread));
    for (const [thread] of anchored) unplaced.delete(thread);
    const row = createLine(line);
    if (anchored.length === 0) return [row];
    const cell = h('td', { colSpan: 4 }, ...anchored.map(([, element]) => element));
    return [row, h('tr', { className: 'thread-row' }, cell)];
  };

  let lineBudget = MAX_INITIAL_LINES;
  const createLines = (hunk: Hunk): HTMLElement[] => {
    const shown = Math.min(hunk.lines.length, lineBudget);
    lineBudget -= shown;
    const body = h('tbody', {}, ...hunk.lines.slice(0, shown).flatMap(createRows));
    const table = h('table', { className: 'lines' }, body);
    if (shown === hunk.lines.length) return [table];
    const more = h(
      'button',
      {
        type: 'button',
        className: 'button more-lines',
        onclick: () => {
          // Threads on these lines move up here from the end of the file.
          body.append(...hunk.lines.slice(shown).flatMap(createRows));
          more.remove();
          if (unplaced.size === 0) otherThreads.remove();
        },
      },
      `Show ${shown > 0 ? 'the other ' : ''}${plural(hunk.lines.length - shown, 'line')} of this hunk`,
    );
    return [table, more];
  };

  const createSection = (hunk: Hunk | null, index: number) => {
    const checkbox = h('input', {
      type: 'checkbox',
      onchange: () => onToggleHunk(index, checkbox.checked),
    });
    const title = hunk ? `Hunk ${index + 1} of ${total}` : 'Whole file';
    const element = h(
      'section',
      {
        className: 'hunk',
        tabIndex: -1,
        attrs: { 'aria-label': title },
        onclick: (event: MouseEvent) => {
          // Selecting redraws the checkbox before its change event, which would undo the click.
          // The change handler selects the hunk itself.
          if (event.target !== checkbox) onSelect(index);
        },
      },
      h(
        'header',
        { className: 'hunk-header' },
        h('span', { className: 'hunk-title' }, title),
        !!hunk?.section && h('code', { className: 'hunk-section' }, hunk.section),
        h('label', { className: 'check' }, checkbox, 'Reviewed'),
      ),
      ...(hunk
        ? createLines(hunk)
        : [
            h(
              'p',
              { className: 'no-patch' },
              NO_PATCH_MESSAGES[file.noPatchReason ?? 'unavailable'],
              !!file.url && ' ',
              !!file.url && externalLink(file.url, 'Open the file’s changes on GitHub'),
            ),
          ]),
    );
    return { element, checkbox };
  };

  const sections = file.hunks.length > 0 ? file.hunks.map(createSection) : [createSection(null, 0)];

  const otherThreads = h(
    'section',
    { className: 'file-threads', attrs: { 'aria-label': 'Other comments on this file' } },
    h('h3', {}, 'Other comments on this file'),
    ...unplaced.values(),
  );

  const header = h(
    'header',
    { className: 'file-header' },
    h('h2', {}, file.path),
    h(
      'p',
      { className: 'file-meta' },
      h('span', { className: `status status--${file.status}` }, STATUS_LABELS[file.status]),
      h('span', { className: 'added' }, `+${file.additions}`),
      h('span', { className: 'removed' }, `−${file.deletions}`),
      threads.length > 0 && h('span', {}, plural(threads.length, 'comment thread')),
      !!file.previousPath && h('span', {}, 'from ', h('code', {}, file.previousPath)),
    ),
    h('label', { className: 'check' }, fileCheckbox, 'File reviewed'),
  );
  const element = h(
    'article',
    { className: 'file' },
    header,
    ...sections.map((section) => section.element),
    !!file.patchTruncated &&
      h(
        'p',
        { className: 'notice' },
        'The diff is cut off here because it is too long. ',
        !!file.url && externalLink(file.url, 'See the rest on GitHub'),
      ),
    unplaced.size > 0 && otherThreads,
  );

  return {
    element,
    update(currentHunk) {
      const count = review.reviewedCount(file.path);
      fileCheckbox.checked = count === total;
      fileCheckbox.indeterminate = count > 0 && count < total;
      sections.forEach((section, index) => {
        const reviewed = review.isReviewed(file.path, index);
        section.checkbox.checked = reviewed;
        section.element.classList.toggle('is-reviewed', reviewed);
        if (index === currentHunk) section.element.setAttribute('aria-current', 'true');
        else section.element.removeAttribute('aria-current');
      });
    },
    hunkInView(currentHunk, viewport) {
      // The file header sticks to the top and covers what scrolls beneath it.
      const top = Math.max(viewport.top, header.getBoundingClientRect().bottom);
      const visible = sections.map((section) => {
        const rect = section.element.getBoundingClientRect();
        return Math.min(rect.bottom, viewport.bottom) - Math.max(rect.top, top);
      });
      const currentHeight = sections[currentHunk]?.element.offsetHeight ?? 0;
      if ((visible[currentHunk] ?? 0) >= Math.min(MIN_VISIBLE_PX, currentHeight)) {
        return currentHunk;
      }
      const most = Math.max(...visible);
      return most > 0 ? visible.indexOf(most) : currentHunk;
    },
    focusHunk(index, { scroll } = { scroll: true }) {
      const section = sections[index]?.element;
      section?.focus({ preventScroll: true });
      if (!section || !scroll) return;
      // The sticky file header is taller when a long path wraps.
      section.style.scrollMarginTop = `${header.offsetHeight + 16}px`;
      section.scrollIntoView({ block: 'start' });
    },
  };
}
