import './styles.css';
import type { ReviewStorage } from './core/review';
import { demoProvider } from './providers/demo';
import { createGitHubProvider } from './providers/github';
import {
  formatReference,
  parsePullRequestReference,
  pullRequestUrl,
  type PullRequestReference,
} from './providers/github/reference';
import { TokenStore } from './providers/github/token';
import { LoadError, type ProviderCapabilities } from './providers/provider';
import type { ChangeSet } from './core/model';
import { createLanding, type FailedReference } from './ui/landing';
import { describeLoadError } from './ui/load-error';
import { createLoading } from './ui/loading';
import { createReviewView, type ReviewView } from './ui/review-view';

/** Reading `localStorage` or `sessionStorage` throws when the browser blocks site data. */
function getStorage(name: 'localStorage' | 'sessionStorage'): Storage | null {
  try {
    return window[name];
  } catch {
    return null;
  }
}

/** Previews of this project share the live site's storage, so each keeps its own progress. */
function getReviewStorage(): ReviewStorage | null {
  const storage = getStorage('localStorage');
  const preview = /\/pr-preview\/(pr-\d+)\//.exec(location.pathname)?.[1];
  if (!storage || !preview) return storage;
  return {
    getItem: (key) => storage.getItem(`${preview}:${key}`),
    setItem: (key, value) => storage.setItem(`${preview}:${key}`, value),
  };
}

const app = document.querySelector<HTMLElement>('#app')!;
const reviewStorage = getReviewStorage();
const tokens = new TokenStore(getStorage('sessionStorage'));
const github = createGitHubProvider(tokens.get);
const demo = await demoProvider.load();
let review: ReviewView | null = null;
let loading: AbortController | null = null;

const openDemo = (): void => navigate('?demo');

function navigate(query: string): void {
  history.pushState(null, '', `${location.pathname}${query}`);
  render();
  focusOn('h1');
}

/** Screen readers and keyboard users would otherwise be left on a removed element. */
function focusOn(selector: string): void {
  const element = app.querySelector<HTMLElement>(selector);
  element?.setAttribute('tabindex', '-1');
  element?.focus();
}

function show(title: string, element: HTMLElement): void {
  review?.destroy();
  review = null;
  document.title = title ? `${title} · Pull Request Palace` : 'Pull Request Palace';
  app.replaceChildren(element);
  window.scrollTo(0, 0);
}

function showReview(changeSet: ChangeSet, capabilities: ProviderCapabilities): void {
  const view = createReviewView({
    changeSet,
    capabilities,
    storage: reviewStorage,
    onLeave: () => navigate(''),
  });
  show(changeSet.title, view.element);
  review = view;
}

function showLanding(input = '', failed: FailedReference | null = null): void {
  show(
    '',
    createLanding({
      demo,
      tokens,
      input,
      failed,
      onOpen: (reference) => navigate(`?pr=${encodeURIComponent(pullRequestUrl(reference))}`),
      onRetry: () => {
        render();
        focusOn('h1');
      },
      onOpenDemo: openDemo,
    }),
  );
}

async function load(reference: PullRequestReference): Promise<void> {
  const controller = new AbortController();
  loading = controller;
  show(
    formatReference(reference),
    createLoading(formatReference(reference), () => navigate('')),
  );
  try {
    const changeSet = await github.load(reference, controller.signal);
    if (controller.signal.aborted) return;
    showReview(changeSet, github.capabilities);
    focusOn('h1');
  } catch (error) {
    if (controller.signal.aborted) return;
    const known = error instanceof LoadError ? error : null;
    if (!known) console.error(error);
    showLanding(pullRequestUrl(reference), {
      reference,
      problem: describeLoadError(known, tokens.get() !== null),
    });
    focusOn('#pr-message');
  }
}

function render(): void {
  loading?.abort();
  const params = new URLSearchParams(location.search);
  const shared = params.get('pr');
  if (params.has('demo')) return showReview(demo, demoProvider.capabilities);
  if (shared === null) return showLanding();
  const result = parsePullRequestReference(shared);
  if (result.ok) void load(result.reference);
  else showLanding(shared);
}

window.addEventListener('popstate', render);
render();
