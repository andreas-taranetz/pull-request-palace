import type { ChangeSet } from '../core/model';
import {
  formatReference,
  parsePullRequestReference,
  pullRequestUrl,
  type PullRequestReference,
} from '../providers/github/reference';
import type { TokenStore } from '../providers/github/token';
import { createArcPicture } from './arc';
import { externalLink, h, plural } from './dom';
import type { LoadProblem } from './load-error';
import { createTokenForm } from './token-form';

export interface FailedReference {
  reference: PullRequestReference;
  problem: LoadProblem;
}

interface LandingOptions {
  demo: ChangeSet;
  tokens: TokenStore;
  /** Prefills the link field. If it is no valid link, the page opens with an explanation. */
  input: string;
  /** The pull request that was requested but could not be loaded. */
  failed: FailedReference | null;
  onOpen: (reference: PullRequestReference) => void;
  onRetry: () => void;
  onOpenDemo: () => void;
}

export function createLanding(options: LandingOptions): HTMLElement {
  const { demo, tokens, failed, onOpen, onRetry, onOpenDemo } = options;
  const input = h('input', {
    id: 'pr-input',
    type: 'text',
    inputMode: 'url',
    autocomplete: 'off',
    autocapitalize: 'none',
    spellcheck: false,
    placeholder: 'https://github.com/owner/repo/pull/123',
    value: options.input,
    attrs: { 'aria-describedby': 'pr-message' },
  });
  const message = h('div', { id: 'pr-message', className: 'message', attrs: { role: 'status' } });

  /** Returns the reference, or explains what is wrong with the input. */
  const validate = (): PullRequestReference | null => {
    const result = parsePullRequestReference(input.value);
    if (result.ok) return result.reference;
    input.setAttribute('aria-invalid', 'true');
    message.className = 'message message--error';
    message.replaceChildren(result.message);
    return null;
  };

  const form = h(
    'form',
    {
      className: 'entry',
      noValidate: true,
      onsubmit: (event: SubmitEvent) => {
        event.preventDefault();
        const reference = validate();
        if (reference) onOpen(reference);
        else input.focus();
      },
    },
    h('label', { htmlFor: 'pr-input' }, 'GitHub pull request'),
    h(
      'div',
      { className: 'entry-row' },
      input,
      h('button', { type: 'submit', className: 'button button--primary' }, 'Step inside'),
      h('button', { type: 'button', className: 'button', onclick: onOpenDemo }, 'Try the demo'),
    ),
    message,
  );

  if (failed) {
    message.className = 'message message--error';
    message.replaceChildren(
      h('p', {}, h('strong', {}, formatReference(failed.reference)), ` ${failed.problem.text}`),
      h(
        'div',
        { className: 'entry-row' },
        h('button', { type: 'button', className: 'button', onclick: onRetry }, 'Try again'),
        externalLink(pullRequestUrl(failed.reference), 'Open it on GitHub'),
      ),
    );
  } else if (options.input) {
    validate();
  }

  return h(
    'main',
    { className: 'landing' },
    h(
      'div',
      { className: 'intro' },
      h('h1', {}, 'Pull Request Palace'),
      h('p', { className: 'tagline' }, 'Step inside a pull request.'),
      form,
      createTokenForm({
        tokens,
        open: failed?.problem.tokenHelps ?? false,
        onChange: () => {
          // Retrying would discard a link that was typed in the meantime.
          if (failed && input.value === options.input) onRetry();
        },
      }),
    ),
    h(
      'figure',
      { className: 'room' },
      createArcPicture(demo),
      h(
        'figcaption',
        {},
        `The demo pull request as seen from your chair: ${plural(demo.files.length, 'file')}, each a spine, with a band for every change.`,
      ),
    ),
    h(
      'section',
      { className: 'why', attrs: { 'aria-labelledby': 'why-title' } },
      h('h2', { id: 'why-title' }, 'What VR adds'),
      h(
        'p',
        {},
        'In a list, every file looks the same and disappears when you scroll. In a room, each file keeps its place. You remember that the migration was on the left, see how much is still open without counting, and keep the rest of the change in view while you read one part of it.',
      ),
      h(
        'p',
        {},
        'The room is designed for sitting still: everything is in front of you, and you never have to turn around. The 3D room and headset support are still being built. Today you can review pull requests in 2D, on a computer or a phone.',
      ),
    ),
    h(
      'footer',
      { className: 'landing-footer' },
      'No account, no tracking, no server. Pull requests come straight from GitHub, and your review progress stays in this browser.',
    ),
  );
}
