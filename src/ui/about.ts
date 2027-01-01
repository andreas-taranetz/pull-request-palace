import type { ChangeSet } from '../core/model';
import { externalLink, h, plural } from './dom';

type Part = Node | string;

function summary({ state, author, headBranch, baseBranch }: ChangeSet): Part[] {
  const head = h('code', {}, headBranch);
  const base = h('code', {}, baseBranch);
  switch (state) {
    case 'merged':
      return [head, ` by ${author.name} was merged into `, base, '. '];
    case 'closed':
      return [head, ` by ${author.name} was closed without merging into `, base, '. '];
    default:
      return [
        state === 'draft' ? 'Draft: ' : '',
        `${author.name} wants to merge `,
        head,
        ' into ',
        base,
        '. ',
      ];
  }
}

/** What the change is about, and how to share it or find the original. */
export function createAbout(changeSet: ChangeSet): HTMLElement {
  const { files, url, description } = changeSet;
  const totals = changeSet.totals ?? {
    files: files.length,
    additions: files.reduce((sum, file) => sum + file.additions, 0),
    deletions: files.reduce((sum, file) => sum + file.deletions, 0),
  };
  const copyButton = h(
    'button',
    {
      type: 'button',
      className: 'button',
      onclick: async () => {
        try {
          await navigator.clipboard.writeText(location.href);
          copyButton.textContent = 'Link copied ✓';
        } catch {
          copyButton.textContent = 'Copy it from the address bar';
        }
      },
    },
    'Copy share link',
  );

  return h(
    'details',
    { className: 'about', open: true },
    h('summary', {}, 'About this pull request'),
    h(
      'p',
      { className: 'about-meta' },
      ...summary(changeSet),
      `${plural(totals.files, 'file')}, `,
      h('span', { className: 'added' }, `+${totals.additions}`),
      ' ',
      h('span', { className: 'removed' }, `−${totals.deletions}`),
    ),
    totals.files > files.length &&
      h(
        'p',
        { className: 'notice' },
        `GitHub only delivers the first ${files.length} files. The other ${totals.files - files.length} are missing here and don’t count towards your progress.`,
      ),
    !!description &&
      h(
        'div',
        {
          className: 'description',
          tabIndex: 0,
          attrs: { role: 'region', 'aria-label': 'Description' },
        },
        description,
      ),
    !!url &&
      h('div', { className: 'about-actions' }, copyButton, externalLink(url, 'Open on GitHub')),
  );
}
