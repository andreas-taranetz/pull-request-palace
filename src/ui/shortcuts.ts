import { h } from './dom';

export type Command =
  | 'next-hunk'
  | 'previous-hunk'
  | 'next-file'
  | 'previous-file'
  | 'toggle-reviewed'
  | 'first-unreviewed'
  | 'help';

const SHORTCUTS: [key: string, command: Command, label: string][] = [
  ['j', 'next-hunk', 'Next hunk'],
  ['k', 'previous-hunk', 'Previous hunk'],
  ['n', 'next-file', 'Next file'],
  ['p', 'previous-file', 'Previous file'],
  ['x', 'toggle-reviewed', 'Mark the current hunk reviewed or unreviewed'],
  ['u', 'first-unreviewed', 'Go to the first unreviewed hunk'],
  ['?', 'help', 'Show or close this list'],
];

const TEXT_ENTRY = 'input:not([type="checkbox"]), textarea, select, [contenteditable]';

/** Returns the command for a key press, or null if the key belongs to the page or the browser. */
export function commandForEvent(event: KeyboardEvent): Command | null {
  if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return null;
  if (event.target instanceof Element && event.target.closest(TEXT_ENTRY)) return null;
  const command = SHORTCUTS.find(([key]) => key === event.key.toLowerCase())?.[1] ?? null;
  return event.repeat && (command === 'toggle-reviewed' || command === 'help') ? null : command;
}

export function createShortcutHelp(): HTMLDialogElement {
  const dialog: HTMLDialogElement = h(
    'dialog',
    {
      className: 'help',
      attrs: { 'aria-labelledby': 'help-title' },
      onclick: (event) => {
        if (event.target === dialog) dialog.close();
      },
    },
    h(
      'div',
      { className: 'help-content' },
      h('h2', { id: 'help-title' }, 'Keyboard shortcuts'),
      h(
        'dl',
        {},
        ...SHORTCUTS.map(([key, , label]) =>
          h('div', {}, h('dt', {}, h('kbd', {}, key)), h('dd', {}, label)),
        ),
      ),
      h('button', { type: 'button', className: 'button', onclick: () => dialog.close() }, 'Close'),
    ),
  );
  return dialog;
}
