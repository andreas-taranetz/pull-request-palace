/**
 * Platform-neutral change model. Views, layout and review progress depend on these types only,
 * never on the response shapes of GitHub or any other host.
 */

export type FileStatus = 'added' | 'modified' | 'removed' | 'renamed' | 'copied' | 'changed';

export type LineKind = 'context' | 'addition' | 'deletion';

export interface DiffLine {
  kind: LineKind;
  text: string;
  oldNumber: number | null;
  newNumber: number | null;
  /** True when the file ends after this line without a trailing newline. */
  noNewlineAtEnd?: boolean;
}

export interface Hunk {
  /** Derived from content, not position, so it survives unrelated changes elsewhere in the file. */
  fingerprint: string;
  oldStart: number;
  oldLines: number;
  newStart: number;
  newLines: number;
  /** The function or section name after the second `@@`, if any. */
  section: string;
  lines: DiffLine[];
}

export interface FileChange {
  path: string;
  previousPath?: string;
  status: FileStatus;
  additions: number;
  deletions: number;
  /** Empty for binary files, pure renames, and patches the provider did not deliver. */
  hunks: Hunk[];
  noPatchReason?:
    'binary' | 'rename-only' | 'empty' | 'no-text-changes' | 'too-large' | 'unavailable';
  /** True when the provider cut the patch off, so `hunks` does not show every change. */
  patchTruncated?: boolean;
  /** Link to this file's diff on its host, for files that can't be shown completely here. */
  url?: string;
  /** Identifies the new content, e.g. a Git blob SHA. */
  contentId?: string;
}

export interface Actor {
  name: string;
  url?: string;
}

export interface Comment {
  id: string;
  author: Actor;
  body: string;
  createdAt: string;
  url?: string;
}

export interface ReviewThread {
  id: string;
  path: string;
  /** Absent when the thread is attached to the whole file or is outdated. */
  position?: { side: 'old' | 'new'; line: number };
  /** True when the commented lines have changed since. */
  outdated: boolean;
  /** Absent when the provider does not tell. */
  resolved?: boolean;
  comments: Comment[];
  url?: string;
}

export interface Check {
  id: string;
  name: string;
  status:
    | 'queued'
    | 'running'
    | 'success'
    | 'failure'
    | 'timed-out'
    | 'action-required'
    | 'neutral'
    | 'skipped'
    | 'cancelled'
    | 'stale';
  url?: string;
}

export interface ChangeSet {
  /** Stable across new pushes and unique across providers, e.g. `github:<repository id>#1`. */
  id: string;
  /** Human-readable reference, e.g. `owner/repo#1`. */
  reference: string;
  title: string;
  description: string;
  author: Actor;
  baseBranch: string;
  headBranch: string;
  headSha: string;
  state: 'open' | 'draft' | 'merged' | 'closed';
  /** Link to the original on its host. Absent for local or fictional change sets. */
  url?: string;
  files: FileChange[];
  /** The host's own totals. They exceed `files` when it did not return every changed file. */
  totals?: { files: number; additions: number; deletions: number };
  threads: ReviewThread[];
  checks: Check[];
  /** Explains, per optional part, why it is missing or incomplete. */
  incomplete?: { threads?: string; checks?: string };
}
