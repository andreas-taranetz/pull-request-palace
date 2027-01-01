import type { DiffLine, FileChange, FileStatus, Hunk } from '../core/model';
import type { ReviewState } from '../core/review';
import { h } from './dom';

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
  'rename-only': 'The file was moved without changing its content.',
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
      line.text,
      !!line.noNewlineAtEnd &&
        h('span', { className: 'line-note' }, ' (no newline at end of file)'),
    ),
  );
}

export interface FileDiffView {
  element: HTMLElement;
  /** Applies the current review state and marks the current hunk without rebuilding the diff. */
  update(currentHunk: number): void;
  focusHunk(index: number, options?: { scroll: boolean }): void;
}

interface FileDiffOptions {
  file: FileChange;
  review: ReviewState;
  onSelect: (hunk: number) => void;
  onToggleHunk: (hunk: number, reviewed: boolean) => void;
  onToggleFile: (reviewed: boolean) => void;
}

export function createFileDiff(options: FileDiffOptions): FileDiffView {
  const { file, review, onSelect, onToggleHunk, onToggleFile } = options;
  const total = review.unitCount(file.path);

  const fileCheckbox = h('input', {
    type: 'checkbox',
    onchange: () => onToggleFile(fileCheckbox.checked),
  });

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
      hunk
        ? h('table', { className: 'lines' }, h('tbody', {}, ...hunk.lines.map(createLine)))
        : h('p', { className: 'no-patch' }, NO_PATCH_MESSAGES[file.noPatchReason ?? 'unavailable']),
    );
    return { element, checkbox };
  };

  const sections = file.hunks.length > 0 ? file.hunks.map(createSection) : [createSection(null, 0)];

  const element = h(
    'article',
    { className: 'file' },
    h(
      'header',
      { className: 'file-header' },
      h('h2', {}, file.path),
      h(
        'p',
        { className: 'file-meta' },
        h('span', { className: `status status--${file.status}` }, STATUS_LABELS[file.status]),
        h('span', { className: 'added' }, `+${file.additions}`),
        h('span', { className: 'removed' }, `−${file.deletions}`),
        !!file.previousPath && h('span', {}, 'from ', h('code', {}, file.previousPath)),
      ),
      h('label', { className: 'check' }, fileCheckbox, 'File reviewed'),
    ),
    ...sections.map((section) => section.element),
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
    focusHunk(index, { scroll } = { scroll: true }) {
      const section = sections[index]?.element;
      section?.focus({ preventScroll: true });
      if (scroll) section?.scrollIntoView({ block: 'start' });
    },
  };
}
