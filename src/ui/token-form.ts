import type { TokenStore } from '../providers/github/token';
import { externalLink, h } from './dom';

interface TokenFormOptions {
  tokens: TokenStore;
  open: boolean;
  onChange: () => void;
}

/** The stored token is only ever reported as present, never shown again. */
export function createTokenForm({ tokens, open, onChange }: TokenFormOptions): HTMLElement {
  const status = h('p', { id: 'token-status', attrs: { role: 'status' } });
  // Not a password field: browsers offer to save those permanently. CSS hides the characters.
  const input = h('input', {
    id: 'token-input',
    className: 'token-input',
    type: 'text',
    autocomplete: 'off',
    autocapitalize: 'none',
    spellcheck: false,
    attrs: { 'aria-describedby': 'token-status' },
  });
  const clear = h(
    'button',
    {
      type: 'button',
      className: 'button',
      onclick: () => {
        tokens.clear();
        update('The token was cleared.');
        input.focus();
        onChange();
      },
    },
    'Clear token',
  );
  const update = (text: string): void => {
    status.textContent = text;
    clear.hidden = tokens.get() === null;
  };
  update(tokens.get() ? 'A token is in use in this tab.' : '');

  return h(
    'details',
    { className: 'token', open },
    h('summary', {}, 'Access token for private pull requests and higher limits'),
    h(
      'p',
      {},
      'Public pull requests need no token. For private ones, ',
      externalLink(
        'https://github.com/settings/personal-access-tokens/new',
        'create a fine-grained token',
      ),
      ' for the repository with read access to Metadata, Contents, Pull requests, Actions and Commit statuses. It stays in this browser tab, is sent only to api.github.com, and is gone when you close the tab.',
    ),
    h(
      'form',
      {
        noValidate: true,
        onsubmit: (event: SubmitEvent) => {
          event.preventDefault();
          const accepted = tokens.set(input.value);
          input.value = '';
          if (!accepted) {
            update('That doesn’t look like a GitHub token. Copy the whole token and try again.');
            input.focus();
            return;
          }
          update('The token is in use in this tab.');
          onChange();
        },
      },
      h('label', { htmlFor: 'token-input' }, 'GitHub access token'),
      h(
        'div',
        { className: 'entry-row' },
        input,
        h('button', { type: 'submit', className: 'button' }, 'Use token'),
        clear,
      ),
    ),
    status,
  );
}
