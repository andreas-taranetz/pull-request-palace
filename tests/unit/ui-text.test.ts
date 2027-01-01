import { describe, expect, it } from 'vitest';
import type { Check } from '../../src/core/model';
import { LoadError } from '../../src/providers/provider';
import { summarizeChecks } from '../../src/ui/checks';
import { describeLoadError } from '../../src/ui/load-error';

describe('describeLoadError', () => {
  const now = new Date('2027-01-01T12:00:00Z');

  it('says when a rate limit ends', () => {
    const error = new LoadError('rate-limit', new Date('2027-01-01T12:11:30Z'));
    expect(describeLoadError(error, false, now).text).toContain('in 12 minutes');
    const unknown = describeLoadError(new LoadError('rate-limit'), true, now);
    expect(unknown.text).toContain('in a few minutes');
    expect(unknown.tokenHelps).toBe(false);
  });

  it('points to a token only where one can help', () => {
    expect(describeLoadError(new LoadError('not-found'), false).text).toContain(
      'add an access token',
    );
    expect(describeLoadError(new LoadError('not-found'), true).text).toContain('your access token');
    expect(describeLoadError(new LoadError('network'), false).tokenHelps).toBe(false);
  });

  it('has a distinct text for every kind of error', () => {
    const kinds = [
      'not-found',
      'rate-limit',
      'network',
      'bad-token',
      'forbidden',
      'server',
    ] as const;
    const texts = [null, ...kinds.map((kind) => new LoadError(kind))].map(
      (error) => describeLoadError(error, false).text,
    );
    expect(new Set(texts).size).toBe(texts.length);
  });
});

describe('summarizeChecks', () => {
  it('counts by result, most urgent first', () => {
    const checks = (['success', 'running', 'failure', 'success'] as const).map(
      (status, id): Check => ({ id: String(id), name: `check ${id}`, status }),
    );
    expect(summarizeChecks(checks)).toBe('1 failed, 1 running, 2 passed');
    expect(summarizeChecks([])).toBe('');
  });
});
