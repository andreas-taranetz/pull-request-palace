import type { Check } from '../../core/model';
import { LoadError, type ChangeSetProvider } from '../provider';
import { createGitHubApi } from './api';
import { mapCheck, mapFile, mapPullRequest, mapStatus, mapThreads, mapWorkflowRuns } from './map';
import type { PullRequestReference } from './reference';
import type {
  CheckRunsResponse,
  CombinedStatusResponse,
  FileResponse,
  PullRequestResponse,
  ReviewCommentResponse,
  WorkflowRunsResponse,
} from './responses';

/** GitHub addresses a file's diff by the SHA-256 of its path. */
async function diffUrl(filesUrl: string, path: string): Promise<string> {
  // Missing when the site is served over plain HTTP.
  const subtle: SubtleCrypto | undefined = crypto.subtle;
  if (!subtle) return filesUrl;
  const digest = await subtle.digest('SHA-256', new TextEncoder().encode(path));
  const hex = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0'));
  return `${filesUrl}#diff-${hex.join('')}`;
}

/** Comments and checks are extras: without them the diff can still be reviewed. */
async function optional<T>(
  load: Promise<{ items: T[]; complete: boolean }>,
  explain: (error: LoadError) => string,
): Promise<{ items: T[]; problem?: string }> {
  try {
    const { items, complete } = await load;
    return complete ? { items } : { items, problem: 'Only the first 3,000 are shown.' };
  } catch (error) {
    if (!(error instanceof LoadError)) throw error;
    return { items: [], problem: explain(error) };
  }
}

export function createGitHubProvider(
  getToken: () => string | null,
  fetchFn?: typeof fetch,
): ChangeSetProvider<PullRequestReference> {
  const api = createGitHubApi(getToken, fetchFn);

  const explain =
    (what: string, forbidden: string) =>
    (error: LoadError): string => {
      if (error.kind === 'rate-limit')
        return `GitHub’s request limit was reached before the ${what} loaded.`;
      if (isForbidden(error)) return forbidden;
      return `The ${what} couldn’t be loaded. Reload the page to try again.`;
    };

  const isForbidden = ({ kind }: LoadError): boolean =>
    getToken() !== null && (kind === 'forbidden' || kind === 'not-found');

  /**
   * Fine-grained tokens can't read check runs of private repositories, whatever their
   * permissions. They can read workflow runs, which cover GitHub Actions but no other app.
   */
  async function loadCheckRuns(
    repository: string,
    sha: string,
    signal?: AbortSignal,
  ): Promise<{ items: Check[]; problem?: string }> {
    let refused = false;
    const runs = await optional(
      api.getAll(
        `${repository}/commits/${sha}/check-runs`,
        (page: CheckRunsResponse) => page.check_runs,
        signal,
      ),
      (error) => {
        refused = isForbidden(error);
        return explain('check runs', '')(error);
      },
    );
    if (!refused) return { ...runs, items: runs.items.map(mapCheck) };

    const workflows = await optional(
      api.getAll(
        `${repository}/actions/runs?head_sha=${sha}`,
        (page: WorkflowRunsResponse) => page.workflow_runs,
        signal,
      ),
      explain(
        'GitHub Actions results',
        'To see GitHub Actions results, the access token needs read access to Actions.',
      ),
    );
    return {
      items: mapWorkflowRuns(workflows.items),
      problem: [
        workflows.problem,
        'Checks from apps other than GitHub Actions may be missing, because GitHub doesn’t let fine-grained tokens read them in private repositories.',
      ]
        .filter(Boolean)
        .join(' '),
    };
  }

  return {
    id: 'github',
    capabilities: { comments: true, checks: true, viewedStateSync: false, suggestions: false },
    async load(reference, signal) {
      const { owner, repo, number } = reference;
      const pull = await api.get<PullRequestResponse>(
        `/repos/${owner}/${repo}/pulls/${number}`,
        signal,
      );
      // The repository may have been renamed, and its current name saves redirects.
      const repository = `/repos/${pull.base.repo.full_name}`;
      const pullPath = `${repository}/pulls/${number}`;
      // The diff comes first, so that near the rate limit the extras can't use up its requests.
      const files = await api.getAll(`${pullPath}/files`, (page: FileResponse[]) => page, signal);
      const [comments, runs, statuses] = await Promise.all([
        optional(
          api.getAll(`${pullPath}/comments`, (page: ReviewCommentResponse[]) => page, signal),
          explain('comments', 'The access token may not read the comments.'),
        ),
        loadCheckRuns(repository, pull.head.sha, signal),
        optional(
          api.getAll(
            `${repository}/commits/${pull.head.sha}/status`,
            (page: CombinedStatusResponse) => page.statuses,
            signal,
          ),
          explain(
            'commit statuses',
            'To see commit statuses, the access token needs read access to Commit statuses.',
          ),
        ),
      ]);
      const changeSet = mapPullRequest(pull);
      const mappedFiles = files.items.map(mapFile);
      for (const file of mappedFiles) {
        if (changeSet.url && (file.noPatchReason || file.patchTruncated)) {
          file.url = await diffUrl(`${changeSet.url}/files`, file.path);
        }
      }
      return {
        ...changeSet,
        files: mappedFiles,
        threads: mapThreads(comments.items),
        checks: [...runs.items, ...statuses.items.map(mapStatus)],
        incomplete: {
          ...(comments.problem && { threads: comments.problem }),
          ...(runs.problem || statuses.problem
            ? { checks: [runs.problem, statuses.problem].filter(Boolean).join(' ') }
            : {}),
        },
      };
    },
  };
}
