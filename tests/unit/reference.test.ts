import { describe, expect, it } from 'vitest';
import {
  formatReference,
  parsePullRequestReference,
  pullRequestUrl,
} from '../../src/providers/github/reference';

const expected = { owner: 'octo-org', repo: 'hello.world', number: 42 };
const url = 'https://github.com/octo-org/hello.world/pull/42';

describe('parsePullRequestReference', () => {
  it.each([
    ['a plain URL', url],
    ['surrounding whitespace', `  ${url} \n`],
    ['a trailing slash', `${url}/`],
    ['a trailing path', `${url}/files`],
    ['a commit path', `${url}/commits/0a1b2c3`],
    ['a query string', `${url}?w=1&diff=split`],
    ['a path, query and fragment', `${url}/files?w=1#diff-abc`],
    ['http', url.replace('https', 'http')],
    ['www', url.replace('github.com', 'www.github.com')],
    ['no protocol', url.replace('https://', '')],
    ['shorthand', 'octo-org/hello.world#42'],
    ['a bare share query', `?pr=${encodeURIComponent(url)}`],
    [
      'a share URL',
      `https://andreas-taranetz.github.io/pull-request-palace/?pr=${encodeURIComponent(url)}`,
    ],
    ['a share URL on another domain', `https://palace.example/?x=1&pr=${encodeURIComponent(url)}`],
    ['a share URL with shorthand', '?pr=octo-org%2Fhello.world%2342'],
  ])('accepts %s', (_, input) => {
    expect(parsePullRequestReference(input)).toEqual({ ok: true, reference: expected });
  });

  it.each([
    ['nothing', '   ', /paste a pull request link/i],
    ['free text', 'my pull request', /doesn’t look like a pull request/i],
    ['a bare number', '#42', /doesn’t look like a pull request/i],
    ['another protocol', 'javascript:alert(1)', /doesn’t look like a pull request/i],
    ['another host', 'https://gitlab.com/a/b/-/merge_requests/1', /only pull requests on github/i],
    [
      'a lookalike host',
      'https://github.com.evil.test/a/b/pull/1',
      /only pull requests on github/i,
    ],
    ['a repository', 'https://github.com/octo-org/hello', /isn’t a pull request/i],
    ['an issue', 'https://github.com/octo-org/hello/issues/42', /isn’t a pull request/i],
    ['a missing number', 'https://github.com/octo-org/hello/pull', /number is missing/i],
    ['a non-numeric number', 'https://github.com/octo-org/hello/pull/4x', /number is missing/i],
    ['zero', 'octo-org/hello#0', /number is missing/i],
    ['an unsafe number', 'octo-org/hello#99999999999999999999', /number is missing/i],
    ['an invalid owner', '-octo/hello#1', /isn’t valid on GitHub/i],
    ['an owner with an underscore', 'octo_org/hello#1', /isn’t valid on GitHub/i],
    ['an owner ending in a hyphen', 'octo-/hello#1', /isn’t valid on GitHub/i],
    ['an owner that is too long', `${'a'.repeat(40)}/hello#1`, /isn’t valid on GitHub/i],
    ['an empty share link', '?pr=', /share link doesn’t contain/i],
    ['a share link without pr', '?demo', /share link doesn’t contain/i],
    ['a nested share link', '?pr=%3Fpr%3Da%252Fb%25231', /share link doesn’t contain/i],
  ])('rejects %s', (_, input, message) => {
    const result = parsePullRequestReference(input);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toMatch(message);
  });

  it('never repeats the input in an error, in case it was a secret', () => {
    const result = parsePullRequestReference('github_pat_SECRET');
    expect(JSON.stringify(result)).not.toContain('SECRET');
  });

  it('formats a reference', () => {
    expect(formatReference(expected)).toBe('octo-org/hello.world#42');
    expect(pullRequestUrl(expected)).toBe(url);
  });
});
