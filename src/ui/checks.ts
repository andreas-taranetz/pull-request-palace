import type { Check } from '../core/model';
import { externalLink, h } from './dom';

/** Most urgent first. The order of the list follows it too. */
const STATUSES: Record<Check['status'], { label: string; tone: 'bad' | 'open' | 'good' | 'none' }> =
  {
    failure: { label: 'failed', tone: 'bad' },
    'timed-out': { label: 'timed out', tone: 'bad' },
    'action-required': { label: 'needs action', tone: 'bad' },
    cancelled: { label: 'cancelled', tone: 'none' },
    stale: { label: 'stale', tone: 'none' },
    running: { label: 'running', tone: 'open' },
    queued: { label: 'queued', tone: 'open' },
    success: { label: 'passed', tone: 'good' },
    neutral: { label: 'neutral', tone: 'none' },
    skipped: { label: 'skipped', tone: 'none' },
  };
const ORDER = Object.keys(STATUSES) as Check['status'][];

export function summarizeChecks(checks: readonly Check[]): string {
  return ORDER.map((status) => ({
    count: checks.filter((check) => check.status === status).length,
    label: STATUSES[status].label,
  }))
    .filter(({ count }) => count > 0)
    .map(({ count, label }) => `${count} ${label}`)
    .join(', ');
}

export function createChecks(checks: readonly Check[], problem?: string): HTMLElement {
  const sorted = [...checks].sort(
    (a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status) || a.name.localeCompare(b.name),
  );
  return h(
    'details',
    {
      className: 'checks',
      open: !!problem || checks.some(({ status }) => STATUSES[status].tone === 'bad'),
    },
    h(
      'summary',
      {},
      h('span', { className: 'group-label' }, 'Checks'),
      h(
        'span',
        { className: 'group-count' },
        summarizeChecks(checks) || (problem ? 'not loaded' : 'none'),
      ),
    ),
    !!problem && h('p', { className: 'notice' }, problem),
    sorted.length > 0 &&
      h(
        'ul',
        {},
        ...sorted.map(({ name, url, status }) =>
          h(
            'li',
            { className: 'check-run' },
            url ? externalLink(url, name) : h('span', {}, name),
            h('span', { className: `tone--${STATUSES[status].tone}` }, STATUSES[status].label),
          ),
        ),
      ),
  );
}
