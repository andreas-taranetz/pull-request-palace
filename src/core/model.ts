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
  noPatchReason?: 'binary' | 'rename-only' | 'unavailable';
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
  /** Absent when the thread is attached to the whole file or its position is outdated. */
  position?: { side: 'old' | 'new'; line: number };
  resolved: boolean;
  comments: Comment[];
  url?: string;
}

export interface Check {
  id: string;
  name: string;
  status: 'queued' | 'running' | 'success' | 'failure' | 'neutral' | 'skipped' | 'cancelled';
  url?: string;
}

export interface ChangeSet {
  /** Stable across new pushes and unique across providers, e.g. `github:owner/repo#1`. */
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
  /** Set when the host did not return every changed file. */
  truncated?: { reportedFileCount: number };
  threads: ReviewThread[];
  checks: Check[];
}
