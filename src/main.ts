import './styles.css';
import { demoProvider } from './providers/demo';
import { createLanding } from './ui/landing';
import { createReviewView, type ReviewView } from './ui/review-view';

const app = document.querySelector<HTMLElement>('#app')!;
const demo = await demoProvider.load();
let review: ReviewView | null = null;

/** Reading `localStorage` throws when the browser blocks site data. */
function getStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function navigate(query: string): void {
  history.pushState(null, '', `${location.pathname}${query}`);
  render();
  // Screen readers and keyboard users would otherwise be left on a removed element.
  const heading = app.querySelector('h1');
  heading?.setAttribute('tabindex', '-1');
  heading?.focus();
}

function render(): void {
  const params = new URLSearchParams(location.search);
  review?.destroy();
  review = null;

  if (params.has('demo')) {
    review = createReviewView({
      changeSet: demo,
      storage: getStorage(),
      onLeave: () => navigate(''),
    });
    document.title = `${demo.title} · Pull Request Palace`;
    app.replaceChildren(review.element);
  } else {
    document.title = 'Pull Request Palace';
    app.replaceChildren(
      createLanding({
        demo,
        sharedReference: params.get('pr'),
        onOpenDemo: () => navigate('?demo'),
      }),
    );
  }
  window.scrollTo(0, 0);
}

window.addEventListener('popstate', render);
render();
