import type {
  CheckRunResponse,
  CommitStatusResponse,
  FileResponse,
  PullRequestResponse,
  ReviewCommentResponse,
  WorkflowRunResponse,
} from '../../src/providers/github/responses';

/** Responses in the shape GitHub's REST API returns, reduced to the fields that are used. */

const user = (login: string) => ({ login, html_url: `https://github.com/${login}` });

export const HEAD_SHA = '6acbba1c64c2ce7957e92bf2bac215ba1b2d74f1';

export const pull = (overrides: Partial<PullRequestResponse> = {}): PullRequestResponse => ({
  number: 7,
  title: 'Retry failed uploads',
  body: '<!-- Describe your change -->\r\n\r\nUploads gave up after one error.\r\n\r\nThey now retry three times.',
  html_url: 'https://github.com/octo-org/uploader/pull/7',
  state: 'open',
  draft: false,
  merged: false,
  user: user('mira-holt'),
  base: { ref: 'main', sha: 'base', repo: { id: 42, full_name: 'octo-org/uploader' } },
  head: { ref: 'retry', sha: HEAD_SHA, repo: { full_name: 'octo-org/uploader' } },
  additions: 10,
  deletions: 4,
  changed_files: 4,
  ...overrides,
});

export const fileResponse = (overrides: Partial<FileResponse> = {}): FileResponse => ({
  sha: 'f1',
  filename: 'src/upload.ts',
  status: 'modified',
  additions: 2,
  deletions: 1,
  changes: 3,
  patch: [
    '@@ -1,3 +1,3 @@ export function upload()',
    ' const limit = 1;',
    '-send(file);',
    '+retry(() => send(file));',
    ' done();',
    '@@ -20,2 +20,3 @@',
    ' // end',
    '+export { retry };',
    ' // eof',
  ].join('\n'),
  ...overrides,
});

export const files: FileResponse[] = [
  fileResponse(),
  fileResponse({
    sha: 'f2',
    filename: 'src/retry.ts',
    status: 'added',
    additions: 2,
    deletions: 0,
    changes: 2,
    patch: '@@ -0,0 +1,2 @@\n+export const retry = 3;\n+export default retry;',
  }),
  fileResponse({
    sha: 'f3',
    filename: 'assets/logo.png',
    additions: 0,
    deletions: 0,
    changes: 0,
    patch: undefined,
  } as Partial<FileResponse>),
  fileResponse({
    sha: 'f4',
    filename: 'src/big.ts',
    additions: 9000,
    deletions: 0,
    changes: 9000,
    patch: undefined,
  } as Partial<FileResponse>),
];

export const comment = (
  id: number,
  overrides: Partial<ReviewCommentResponse> = {},
): ReviewCommentResponse => ({
  id,
  path: 'src/upload.ts',
  body: `Comment ${id}`,
  html_url: `https://github.com/octo-org/uploader/pull/7#discussion_r${id}`,
  created_at: '2026-12-29T10:34:51Z',
  user: user('sam'),
  side: 'RIGHT',
  line: 2,
  subject_type: 'line',
  ...overrides,
});

export const comments: ReviewCommentResponse[] = [
  comment(1, { body: 'Should this back off?' }),
  comment(2, { in_reply_to_id: 1, body: 'Good point, **done**.', user: user('mira-holt') }),
  comment(3, { line: null, body: 'Typo in the old version' }),
  comment(4, { path: 'src/gone.ts', body: 'This file is not needed' }),
];

export const checkRun = (
  name: string,
  conclusion: string | null,
  overrides: Partial<CheckRunResponse> = {},
): CheckRunResponse => ({
  id: name.length,
  name,
  status: conclusion ? 'completed' : 'in_progress',
  conclusion,
  html_url: `https://github.com/octo-org/uploader/runs/${name}`,
  ...overrides,
});

export const statuses: CommitStatusResponse[] = [
  {
    id: 20,
    context: 'external/security',
    state: 'error',
    description: 'Scan could not start',
    target_url: 'https://ci.example/build/20',
  },
  {
    id: 21,
    context: 'external/preview',
    state: 'pending',
    description: null,
    target_url: null,
  },
];

export const checkRuns: CheckRunResponse[] = [
  checkRun('build', 'success'),
  checkRun('lint', 'success'),
  checkRun('e2e', 'failure'),
  checkRun('deploy', null),
];

export const workflowRun = (
  id: number,
  overrides: Partial<WorkflowRunResponse> = {},
): WorkflowRunResponse => ({
  id,
  workflow_id: 1,
  name: 'CI',
  path: '.github/workflows/ci.yml',
  event: 'pull_request',
  status: 'completed',
  conclusion: 'success',
  html_url: `https://github.com/octo-org/uploader/actions/runs/${id}`,
  ...overrides,
});
