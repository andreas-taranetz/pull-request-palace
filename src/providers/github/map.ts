import type { Actor, ChangeSet, Check, FileChange, Hunk, ReviewThread } from '../../core/model';
import { parsePatch } from '../../core/patch';
import type {
  CheckRunResponse,
  CommitStatusResponse,
  FileResponse,
  PullRequestResponse,
  ReviewCommentResponse,
  WorkflowRunResponse,
} from './responses';

/** Git's ID for an empty file, in SHA-1 and SHA-256 repositories. */
const EMPTY_BLOBS = new Set([
  'e69de29bb2d1d6434b8b29ae775ad8c2e48c5391',
  '473a0f4c3be8a93681a267e3b1e9a7dcda1185436fe141f7749120a303721813',
]);

/** Links end up in `href`, so anything other than a web address is dropped. */
const webUrl = (url: string | null | undefined): { url?: string } =>
  url && /^https?:\/\//i.test(url) ? { url } : {};

const mapActor = (user: PullRequestResponse['user']): Actor =>
  user ? { name: user.login, ...webUrl(user.html_url) } : { name: 'ghost' };

/**
 * Hides HTML comments that start a line, as in pull request templates. All others can be part of
 * a code example, so they stay, as does everything in a fenced code block.
 */
const cleanText = (text: string | null): string =>
  (text ?? '')
    .replace(/\r\n/g, '\n')
    .replace(/^[ \t]*(`{3,}|~{3,})[\s\S]*?^[ \t]*\1|^ {0,3}<!--[\s\S]*?-->/gm, (match, fence) =>
      fence ? match : '',
    )
    .trim();

export function mapPullRequest(
  pull: PullRequestResponse,
): Omit<ChangeSet, 'files' | 'threads' | 'checks'> {
  const reference = `${pull.base.repo.full_name}#${pull.number}`;
  const fromFork = pull.head.repo?.full_name !== pull.base.repo.full_name;
  return {
    // Progress is saved under this ID, and a repository's number survives renames.
    id: `github:${pull.base.repo.id}#${pull.number}`,
    reference,
    title: pull.title,
    description: cleanText(pull.body),
    author: mapActor(pull.user),
    baseBranch: pull.base.ref,
    headBranch:
      fromFork && pull.head.repo ? `${pull.head.repo.full_name}:${pull.head.ref}` : pull.head.ref,
    headSha: pull.head.sha,
    state: pull.merged
      ? 'merged'
      : pull.state === 'closed'
        ? 'closed'
        : pull.draft
          ? 'draft'
          : 'open',
    ...webUrl(pull.html_url),
    totals: { files: pull.changed_files, additions: pull.additions, deletions: pull.deletions },
  };
}

function noPatchReason(file: FileResponse): NonNullable<FileChange['noPatchReason']> {
  if (file.changes > 0) return 'too-large';
  if (file.status === 'renamed' || file.status === 'copied') return 'rename-only';
  if (file.sha && EMPTY_BLOBS.has(file.sha)) return 'empty';
  // GitHub does not say which of these it is: a binary file, or only new permissions.
  return file.status === 'modified' || file.status === 'changed' ? 'no-text-changes' : 'binary';
}

const countLines = (hunks: Hunk[], kind: 'addition' | 'deletion'): number =>
  hunks.reduce((sum, hunk) => sum + hunk.lines.filter((line) => line.kind === kind).length, 0);

export function mapFile(file: FileResponse): FileChange {
  const hunks = parsePatch(file.patch ?? '');
  const mapped: FileChange = {
    path: file.filename,
    status: file.status === 'unchanged' ? 'changed' : file.status,
    additions: file.additions,
    deletions: file.deletions,
    hunks,
  };
  if (file.previous_filename) mapped.previousPath = file.previous_filename;
  if (file.sha) mapped.contentId = file.sha;
  if (hunks.length === 0) mapped.noPatchReason = noPatchReason(file);
  else if (
    countLines(hunks, 'addition') < file.additions ||
    countLines(hunks, 'deletion') < file.deletions
  ) {
    mapped.patchTruncated = true;
  }
  return mapped;
}

export function mapThreads(comments: ReviewCommentResponse[]): ReviewThread[] {
  const threads = new Map<number, ReviewThread>();
  for (const comment of [...comments].sort((a, b) => a.id - b.id)) {
    // Replies name the first comment of the thread, even if that one was deleted.
    const id = comment.in_reply_to_id ?? comment.id;
    let thread = threads.get(id);
    if (!thread) {
      const line = comment.line ?? null;
      const wholeFile = comment.subject_type === 'file';
      thread = {
        id: String(id),
        path: comment.path,
        outdated: !wholeFile && line === null,
        comments: [],
        ...webUrl(comment.html_url),
      };
      if (!wholeFile && line !== null) {
        thread.position = { side: comment.side === 'LEFT' ? 'old' : 'new', line };
      }
      threads.set(id, thread);
    }
    thread.comments.push({
      id: String(comment.id),
      author: mapActor(comment.user),
      body: cleanText(comment.body),
      createdAt: comment.created_at,
      ...webUrl(comment.html_url),
    });
  }
  return [...threads.values()];
}

const CONCLUSIONS: Record<string, Check['status']> = {
  success: 'success',
  failure: 'failure',
  startup_failure: 'failure',
  timed_out: 'timed-out',
  action_required: 'action-required',
  neutral: 'neutral',
  skipped: 'skipped',
  cancelled: 'cancelled',
  stale: 'stale',
};

export const mapStatus = (status: CommitStatusResponse): Check => ({
  id: `status:${status.id}`,
  name: status.context,
  status:
    status.state === 'error' ? 'failure' : status.state === 'pending' ? 'running' : status.state,
  ...webUrl(status.target_url),
});

export const mapCheck = (run: CheckRunResponse): Check => ({
  id: `check:${run.id}`,
  name: run.name,
  status:
    run.status === 'completed'
      ? (CONCLUSIONS[run.conclusion ?? ''] ?? 'neutral')
      : run.status === 'in_progress'
        ? 'running'
        : 'queued',
  ...webUrl(run.html_url),
});

/** Keeps the newest run per workflow and trigger, as older ones are superseded. */
export function mapWorkflowRuns(runs: WorkflowRunResponse[]): Check[] {
  const latest = new Map<string, WorkflowRunResponse>();
  for (const run of runs) {
    const key = `${run.workflow_id}:${run.event}`;
    if (!latest.has(key)) latest.set(key, run);
  }
  return [...latest.values()].map((run) => ({
    ...mapCheck({ ...run, name: `${run.name ?? run.path} (${run.event})` }),
    id: `workflow:${run.id}`,
  }));
}
