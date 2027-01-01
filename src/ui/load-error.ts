import type { LoadError } from '../providers/provider';

export interface LoadProblem {
  text: string;
  /** Whether adding, replacing or clearing a token can solve it. */
  tokenHelps: boolean;
}

function resetText(resetAt: Date | null, now: Date): string {
  if (!resetAt) return 'Try again in a few minutes.';
  const minutes = Math.max(1, Math.ceil((resetAt.getTime() - now.getTime()) / 60_000));
  const time = resetAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return `You can try again at ${time}, in ${minutes === 1 ? 'about a minute' : `${minutes} minutes`}.`;
}

/** `error` is null for anything unexpected. */
export function describeLoadError(
  error: LoadError | null,
  hasToken: boolean,
  now = new Date(),
): LoadProblem {
  switch (error?.kind) {
    case 'not-found':
      return {
        text: hasToken
          ? 'was not found. It doesn’t exist, or your access token may not read this repository.'
          : 'was not found. It doesn’t exist, or it is private. To open a private pull request, add an access token below.',
        tokenHelps: true,
      };
    case 'rate-limit':
      return {
        text: `can’t be loaded right now because GitHub’s request limit is used up. ${resetText(error.resetAt, now)}${hasToken ? '' : ' With an access token the limit is much higher.'}`,
        tokenHelps: !hasToken,
      };
    case 'bad-token':
      return {
        text: 'can’t be loaded because GitHub rejected your access token. It may have expired or be incomplete. Clear it or enter a new one below.',
        tokenHelps: true,
      };
    case 'forbidden':
      return {
        text: hasToken
          ? 'can’t be loaded because GitHub doesn’t accept this access token here. The organization may have to approve it first. For a public pull request, clear the token and try again.'
          : 'can’t be loaded because GitHub refused access.',
        tokenHelps: true,
      };
    case 'network':
      return {
        text: 'can’t be loaded because GitHub couldn’t be reached. Check your connection and try again.',
        tokenHelps: false,
      };
    case 'server':
      return {
        text: 'can’t be loaded because GitHub answered with an error. Try again in a moment.',
        tokenHelps: false,
      };
    default:
      return {
        text: 'can’t be shown because something unexpected went wrong here. Try again, or open it on GitHub.',
        tokenHelps: false,
      };
  }
}
