/** The parts of GitHub's REST responses that are used. They must not leave this directory. */

interface User {
  login: string;
  html_url: string;
}

interface Branch {
  ref: string;
  sha: string;
  /** Null when the fork was deleted. */
  repo: { full_name: string } | null;
}

export interface PullRequestResponse {
  number: number;
  title: string;
  body: string | null;
  html_url: string;
  state: 'open' | 'closed';
  draft?: boolean;
  merged: boolean;
  /** Null for deleted accounts. */
  user: User | null;
  base: Branch & { repo: { id: number; full_name: string } };
  head: Branch;
  additions: number;
  deletions: number;
  changed_files: number;
}

export interface FileResponse {
  sha: string | null;
  filename: string;
  previous_filename?: string;
  status: 'added' | 'removed' | 'modified' | 'renamed' | 'copied' | 'changed' | 'unchanged';
  additions: number;
  deletions: number;
  changes: number;
  /** Absent for binary files and large diffs. */
  patch?: string;
}

export interface ReviewCommentResponse {
  id: number;
  in_reply_to_id?: number;
  path: string;
  body: string;
  html_url: string;
  created_at: string;
  user: User | null;
  side?: 'LEFT' | 'RIGHT';
  /** Null once the commented lines have changed. `position` is not reliable for that. */
  line?: number | null;
  subject_type?: 'line' | 'file';
}

export interface CheckRunResponse {
  id: number;
  name: string;
  status: string;
  conclusion: string | null;
  html_url: string | null;
}

export interface CommitStatusResponse {
  id: number;
  context: string;
  state: 'error' | 'failure' | 'pending' | 'success';
  description: string | null;
  target_url: string | null;
}

export interface CombinedStatusResponse {
  statuses: CommitStatusResponse[];
}

export interface WorkflowRunResponse {
  id: number;
  workflow_id: number;
  name: string | null;
  path: string;
  event: string;
  status: string;
  conclusion: string | null;
  html_url: string;
}

export interface WorkflowRunsResponse {
  /** Newest first. */
  workflow_runs: WorkflowRunResponse[];
}

export interface CheckRunsResponse {
  total_count: number;
  check_runs: CheckRunResponse[];
}
