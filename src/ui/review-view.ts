import { groupFiles } from '../core/grouping';
import type { ChangeSet, ReviewThread } from '../core/model';
import {
  firstUnreviewed,
  moveFile,
  moveHunk,
  type Direction,
  type Position,
} from '../core/navigation';
import { ReviewState, type ReviewStorage } from '../core/review';
import type { ProviderCapabilities } from '../providers/provider';
import { createAbout } from './about';
import { createChecks } from './checks';
import { createFileDiff, type FileDiffView } from './diff';
import { h, plural } from './dom';
import { createFileList } from './file-list';
import { commandForEvent, createShortcutHelp, type Command } from './shortcuts';
import { createThreadOverview } from './threads';

interface ReviewOptions {
  changeSet: ChangeSet;
  capabilities: ProviderCapabilities;
  storage: ReviewStorage | null;
  onLeave: () => void;
}

export interface ReviewView {
  element: HTMLElement;
  destroy(): void;
}

export function createReviewView(options: ReviewOptions): ReviewView {
  const { changeSet, capabilities, storage, onLeave } = options;
  const review = new ReviewState(changeSet, storage);
  const groups = groupFiles(changeSet.files);
  const files = groups.flatMap((group) => group.files);

  // Comments written before a rename still name the old path.
  const currentPaths = new Map(
    files.flatMap((file) =>
      file.status === 'renamed' && file.previousPath ? [[file.previousPath, file.path]] : [],
    ),
  );
  for (const file of files) currentPaths.set(file.path, file.path);
  const threadsByPath = new Map<string, ReviewThread[]>();
  const strayThreads: ReviewThread[] = [];
  for (const thread of changeSet.threads) {
    const path = currentPaths.get(thread.path);
    if (path === undefined) strayThreads.push(thread);
    else threadsByPath.set(path, [...(threadsByPath.get(path) ?? []), thread]);
  }
  const threadsFor = (path: string): ReviewThread[] => threadsByPath.get(path) ?? [];

  let position: Position = { path: files[0]?.path ?? '', hunk: 0 };
  let diff: FileDiffView | null = null;

  const announcement = h('p', { className: 'announcement', attrs: { role: 'status' } });
  const progressBar = h('progress', { attrs: { 'aria-label': 'Hunks reviewed' } });
  const progressText = h('span', { className: 'progress-text' });
  const stage = h('main', { className: 'stage', onscroll: () => selectHunkInView() });
  const help = createShortcutHelp();
  const fileList = createFileList(
    groups,
    review,
    (path) => threadsFor(path).length,
    (path) => {
      if (path !== position.path) return goTo({ path, hunk: 0 });
      // On phones this only returns from the file list, so keep the reader's place.
      element.dataset.pane = 'diff';
      diff?.focusHunk(position.hunk, { scroll: false });
    },
  );
  const reviewButton = h('button', {
    type: 'button',
    className: 'button button--primary',
    onclick: () => run('toggle-reviewed'),
  });

  const announce = (text: string): void => {
    announcement.textContent = text;
  };

  const update = (): void => {
    fileList.update(position.path);
    diff?.update(position.hunk);
    const progress = review.progress();
    progressBar.max = Math.max(1, progress.totalHunks);
    progressBar.value = progress.reviewedHunks;
    progressText.textContent = `${progress.reviewedHunks} of ${plural(progress.totalHunks, 'hunk')}, ${progress.reviewedFiles} of ${plural(progress.totalFiles, 'file')} reviewed`;
    reviewButton.textContent = review.isReviewed(position.path, position.hunk)
      ? 'Reviewed ✓'
      : 'Mark reviewed';
  };

  const showFile = (path: string): void => {
    const file = files.find((candidate) => candidate.path === path);
    if (!file) {
      stage.replaceChildren(
        h('p', { className: 'no-patch' }, 'This pull request changes no files.'),
      );
      return;
    }
    diff = createFileDiff({
      file,
      threads: threadsFor(path),
      review,
      onSelect: (hunk) => {
        if (hunk === position.hunk) return;
        position = { path, hunk };
        update();
      },
      onToggleHunk: (hunk, reviewed) => setReviewed({ path, hunk }, reviewed),
      onToggleFile: (reviewed) => {
        review.setFileReviewed(path, reviewed);
        update();
        announce(reviewed ? 'File reviewed ✓' : 'File reopened');
      },
    });
    stage.replaceChildren(diff.element);
  };

  const goTo = (next: Position): void => {
    if (next.path !== position.path) showFile(next.path);
    position = next;
    element.dataset.pane = 'diff';
    update();
    fileList.reveal(next.path);
    diff?.focusHunk(next.hunk);
  };

  /** The review button and `x` act on the current hunk, so it must never be off screen. */
  const selectHunkInView = (): void => {
    if (!diff || stage.clientHeight === 0) return;
    const hunk = diff.hunkInView(position.hunk, stage.getBoundingClientRect());
    if (hunk === position.hunk) return;
    position = { ...position, hunk };
    update();
  };

  const setReviewed = (target: Position, reviewed: boolean): void => {
    position = target;
    review.setReviewed(target.path, target.hunk, reviewed);
    update();
    const fileDone = reviewed && review.isFileReviewed(target.path);
    announce(fileDone ? 'Reviewed ✓ File complete' : reviewed ? 'Reviewed ✓' : 'Reopened');
  };

  const step = (move: typeof moveHunk, direction: Direction, noun: string): void => {
    const next = move(files, position, direction);
    if (!next) {
      announce(direction === 1 ? `This is the last ${noun}` : `This is the first ${noun}`);
      return;
    }
    goTo(next);
    announce(`${direction === 1 ? 'Next' : 'Previous'} ${noun}`);
  };

  const run = (command: Command): void => {
    switch (command) {
      case 'next-hunk':
        return step(moveHunk, 1, 'hunk');
      case 'previous-hunk':
        return step(moveHunk, -1, 'hunk');
      case 'next-file':
        return step(moveFile, 1, 'file');
      case 'previous-file':
        return step(moveFile, -1, 'file');
      case 'toggle-reviewed':
        // While the file list covers the diff, show the hunk instead of marking it unseen.
        if (stage.clientHeight === 0) return goTo(position);
        // Never advances: moving on is always a separate, deliberate step.
        return setReviewed(position, !review.isReviewed(position.path, position.hunk));
      case 'first-unreviewed': {
        const next = firstUnreviewed(files, review);
        if (next) goTo(next);
        return announce(next ? 'First unreviewed hunk' : 'Everything is reviewed ✓');
      }
      case 'help':
        return help.open ? help.close() : help.showModal();
    }
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    const command = commandForEvent(event);
    if (!command || files.length === 0 || (help.open && command !== 'help')) return;
    event.preventDefault();
    run(command);
  };

  const action = (label: string, command: Command) =>
    h('button', { type: 'button', className: 'button', onclick: () => run(command) }, label);

  const element = h(
    'div',
    { className: 'review' },
    h(
      'header',
      { className: 'review-header' },
      h('button', { type: 'button', className: 'home', onclick: onLeave }, 'Pull Request Palace'),
      h(
        'div',
        { className: 'review-title' },
        h('h1', {}, changeSet.title),
        h('span', { className: 'reference' }, changeSet.reference),
      ),
      h('div', { className: 'progress' }, progressBar, progressText),
    ),
    h(
      'aside',
      { className: 'sidebar' },
      createAbout(changeSet),
      capabilities.checks && createChecks(changeSet.checks, changeSet.incomplete?.checks),
      capabilities.comments && createThreadOverview(strayThreads, changeSet.incomplete?.threads),
      fileList.element,
    ),
    stage,
    h(
      'div',
      { className: 'actions', attrs: { role: 'group', 'aria-label': 'Review actions' } },
      h(
        'button',
        {
          type: 'button',
          className: 'button files-button',
          onclick: () => {
            element.dataset.pane = 'files';
            fileList.reveal(position.path);
            fileList.focus(position.path);
          },
        },
        'Files',
      ),
      action('Previous', 'previous-hunk'),
      reviewButton,
      action('Next', 'next-hunk'),
      announcement,
      h(
        'button',
        { type: 'button', className: 'button help-button', onclick: () => run('help') },
        'Shortcuts',
      ),
    ),
    help,
  );
  element.dataset.pane = 'files';

  showFile(position.path);
  update();
  document.addEventListener('keydown', onKeyDown);

  return {
    element,
    destroy: () => document.removeEventListener('keydown', onKeyDown),
  };
}
