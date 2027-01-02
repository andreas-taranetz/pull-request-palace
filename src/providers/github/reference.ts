export interface PullRequestReference {
  owner: string;
  repo: string;
  number: number;
}

export type ParseResult =
  { ok: true; reference: PullRequestReference } | { ok: false; message: string };

/** GitHub usernames: letters, digits and inner hyphens, at most 39 characters. */
const OWNER = /^(?!.*-$)[a-z\d][a-z\d-]{0,38}$/i;
const REPO = /^(?!\.{1,2}$)[\w.-]{1,100}$/;
const SHORTHAND = /^([^/\s#]+)\/([^/\s#]+)#(\d+)$/;
const EXAMPLE = 'https://github.com/owner/repo/pull/123';

const fail = (message: string): ParseResult => ({ ok: false, message });

function build(owner: string, repo: string, rawNumber: string): ParseResult {
  if (!OWNER.test(owner) || !REPO.test(repo)) {
    return fail('That owner or repository name isn’t valid on GitHub. Check the link for typos.');
  }
  const number = Number(rawNumber);
  if (!/^\d+$/.test(rawNumber) || !Number.isSafeInteger(number) || number < 1) {
    return fail(`The pull request number is missing or invalid. Try a link like ${EXAMPLE}.`);
  }
  return { ok: true, reference: { owner, repo, number } };
}

function toUrl(input: string): URL | null {
  const candidate = /^(www\.)?github\.com\//i.test(input) ? `https://${input}` : input;
  try {
    const url = new URL(candidate);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url : null;
  } catch {
    return null;
  }
}

/**
 * Accepts a pull request URL, `owner/repo#123`, or a share link carrying either in `?pr=`.
 * Error messages never repeat the input, because people paste secrets by accident.
 */
export function parsePullRequestReference(rawInput: string): ParseResult {
  return parse(rawInput, true);
}

function parse(rawInput: string, allowShareLink: boolean): ParseResult {
  const input = rawInput.trim();
  if (!input) return fail(`Paste a pull request link first, for example ${EXAMPLE}.`);

  const shorthand = SHORTHAND.exec(input);
  if (shorthand) return build(shorthand[1]!, shorthand[2]!, shorthand[3]!);

  if (input.startsWith('?')) return parseShareQuery(new URLSearchParams(input), allowShareLink);

  const url = toUrl(input);
  if (!url) {
    return fail(`That doesn’t look like a pull request. Try ${EXAMPLE} or owner/repo#123.`);
  }

  if (!/^(www\.)?github\.com$/i.test(url.hostname)) {
    if (url.searchParams.has('pr')) return parseShareQuery(url.searchParams, allowShareLink);
    return fail('Only pull requests on github.com are supported right now.');
  }

  const [owner, repo, kind, number] = url.pathname.split('/').filter(Boolean);
  if (!owner || !repo || kind !== 'pull') {
    return fail(`That GitHub link isn’t a pull request. It should look like ${EXAMPLE}.`);
  }
  return build(owner, repo, number ?? '');
}

function parseShareQuery(params: URLSearchParams, allowed: boolean): ParseResult {
  const shared = params.get('pr');
  if (!allowed || !shared) {
    return fail('That share link doesn’t contain a pull request. Ask for a new link.');
  }
  return parse(shared, false);
}

export const formatReference = ({ owner, repo, number }: PullRequestReference): string =>
  `${owner}/${repo}#${number}`;

export const pullRequestUrl = ({ owner, repo, number }: PullRequestReference): string =>
  `https://github.com/${owner}/${repo}/pull/${number}`;
