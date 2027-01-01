import type { ChangeSet } from '../core/model';
import {
  formatReference,
  parsePullRequestReference,
  pullRequestUrl,
} from '../providers/github/reference';
import { createArcPicture } from './arc';
import { h, plural } from './dom';

interface LandingOptions {
  demo: ChangeSet;
  /** The value of `?pr=` when the page was opened through a share link. */
  sharedReference: string | null;
  onOpenDemo: () => void;
}

export function createLanding({ demo, sharedReference, onOpenDemo }: LandingOptions): HTMLElement {
  const input = h('input', {
    id: 'pr-input',
    type: 'text',
    inputMode: 'url',
    autocomplete: 'off',
    autocapitalize: 'none',
    spellcheck: false,
    placeholder: 'https://github.com/owner/repo/pull/123',
    attrs: { 'aria-describedby': 'pr-message' },
  });
  const message = h('div', { id: 'pr-message', className: 'message', attrs: { role: 'status' } });

  const submit = (): void => {
    const result = parsePullRequestReference(input.value);
    if (!result.ok) {
      input.setAttribute('aria-invalid', 'true');
      message.className = 'message message--error';
      message.replaceChildren(result.message);
      return;
    }
    input.removeAttribute('aria-invalid');
    message.className = 'message message--info';
    message.replaceChildren(
      h('strong', {}, formatReference(result.reference)),
      ' is a valid link, but loading pull requests from GitHub isn’t built yet. ',
      h('a', { href: pullRequestUrl(result.reference), rel: 'noreferrer' }, 'Open it on GitHub'),
      ' or try the demo.',
    );
  };

  const form = h(
    'form',
    {
      className: 'entry',
      noValidate: true,
      onsubmit: (event: SubmitEvent) => {
        event.preventDefault();
        submit();
        if (input.hasAttribute('aria-invalid')) input.focus();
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

  if (sharedReference !== null) {
    input.value = sharedReference;
    submit();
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
        'The room is designed for sitting still: everything is in front of you, and you never have to turn around. The 3D room and headset support are still being built. Today you can review the demo in 2D, on a computer or a phone.',
      ),
    ),
    h(
      'footer',
      { className: 'landing-footer' },
      'No account, no tracking, no server. Your review progress stays in this browser.',
    ),
  );
}
