import type { ReviewThread } from '../core/model';
import { externalLink, h, plural } from './dom';

function place({ outdated, position }: ReviewThread): string {
  if (outdated) return 'Outdated: these lines have changed since';
  if (!position) return 'On the whole file';
  return `On ${position.side === 'old' ? 'old line' : 'line'} ${position.line}`;
}

export function createThread(
  thread: ReviewThread,
  { showPath } = { showPath: false },
): HTMLElement {
  return h(
    'article',
    { className: 'thread', attrs: { 'aria-label': 'Comment thread' } },
    h(
      'header',
      {},
      h('span', { className: thread.outdated ? 'outdated' : '' }, place(thread)),
      !!thread.url && externalLink(thread.url, 'View thread on GitHub'),
    ),
    showPath && h('code', { className: 'thread-path' }, thread.path),
    ...thread.comments.map(({ author, body, createdAt }) =>
      h(
        'div',
        { className: 'comment' },
        h(
          'p',
          { className: 'comment-meta' },
          h('strong', {}, author.name),
          ' ',
          h('time', { dateTime: createdAt }, new Date(createdAt).toLocaleDateString()),
        ),
        h('div', { className: 'comment-body' }, body),
      ),
    ),
  );
}

/** Shows what the diff can't: comments on files it no longer contains, and loading problems. */
export function createThreadOverview(
  strayThreads: readonly ReviewThread[],
  problem?: string,
): HTMLElement | null {
  if (strayThreads.length === 0 && !problem) return null;
  return h(
    'details',
    { className: 'stray-threads', open: !!problem },
    h(
      'summary',
      {},
      h(
        'span',
        { className: 'group-label' },
        strayThreads.length ? 'Comments elsewhere' : 'Comments',
      ),
      h(
        'span',
        { className: 'group-count' },
        strayThreads.length ? plural(strayThreads.length, 'thread') : 'not loaded',
      ),
    ),
    !!problem && h('p', { className: 'notice' }, problem),
    strayThreads.length > 0 &&
      h('p', {}, 'These are on files that are not part of the changes shown here.'),
    ...strayThreads.map((thread) => createThread(thread, { showPath: true })),
  );
}
