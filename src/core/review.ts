import type { ChangeSet, FileChange } from './model';

export type ReviewStorage = Pick<Storage, 'getItem' | 'setItem'>;

interface StoredReview {
  headSha: string;
  reviewed: Record<string, string[]>;
}

export interface ReviewProgress {
  reviewedHunks: number;
  totalHunks: number;
  reviewedFiles: number;
  totalFiles: number;
}

/**
 * The things that can be checked off in a file. A file without hunks (binary, pure rename)
 * still has to be reviewed, so it counts as a single unit.
 */
export function reviewUnits(file: FileChange, { headSha, baseBranch }: ChangeSet): string[] {
  const hunks = file.hunks.map((hunk) => hunk.fingerprint);
  if (hunks.length > 0 && !file.patchTruncated) return hunks;
  // Part of the change is not visible here, so anything that could alter it reopens the file:
  // new content, another base branch, or a different size of the change.
  const unseen = `${file.contentId ?? headSha}:${baseBranch}:+${file.additions}-${file.deletions}`;
  return hunks.length > 0
    ? hunks.map((fingerprint) => `${fingerprint}@${unseen}`)
    : [`file:${file.status}:${file.previousPath ?? ''}:${unseen}`];
}

/** Tracks reviewed hunks. File state is always derived, so the two can never disagree. */
export class ReviewState {
  readonly #changeSet: ChangeSet;
  readonly #storage: ReviewStorage | null;
  readonly #units = new Map<string, string[]>();
  readonly #reviewed = new Map<string, Set<string>>();
  #lastStored: string | null = null;

  constructor(changeSet: ChangeSet, storage: ReviewStorage | null = null) {
    this.#changeSet = changeSet;
    this.#storage = storage;
    for (const file of changeSet.files) {
      this.#units.set(file.path, reviewUnits(file, changeSet));
      this.#reviewed.set(file.path, new Set());
    }
    this.#loadStored();
  }

  unitCount(path: string): number {
    return this.#units.get(path)?.length ?? 0;
  }

  reviewedCount(path: string): number {
    return this.#reviewed.get(path)?.size ?? 0;
  }

  isReviewed(path: string, index: number): boolean {
    const unit = this.#units.get(path)?.[index];
    return unit !== undefined && this.#reviewed.get(path)!.has(unit);
  }

  isFileReviewed(path: string): boolean {
    return this.unitCount(path) > 0 && this.reviewedCount(path) === this.unitCount(path);
  }

  setReviewed(path: string, index: number, reviewed: boolean): void {
    const unit = this.#units.get(path)?.[index];
    if (unit === undefined) return;
    this.#loadStored();
    if (reviewed) this.#reviewed.get(path)!.add(unit);
    else this.#reviewed.get(path)!.delete(unit);
    this.#write();
  }

  setFileReviewed(path: string, reviewed: boolean): void {
    const units = this.#units.get(path);
    if (!units) return;
    this.#loadStored();
    this.#reviewed.set(path, new Set(reviewed ? units : []));
    this.#write();
  }

  progress(): ReviewProgress {
    const paths = [...this.#units.keys()];
    const sum = (count: (path: string) => number) => paths.reduce((n, path) => n + count(path), 0);
    return {
      reviewedHunks: sum((path) => this.reviewedCount(path)),
      totalHunks: sum((path) => this.unitCount(path)),
      reviewedFiles: paths.filter((path) => this.isFileReviewed(path)).length,
      totalFiles: paths.length,
    };
  }

  get #key(): string {
    return `pr-palace:review:v1:${this.#changeSet.id}`;
  }

  /**
   * Picks up progress saved by another tab, so that writing does not erase it. If nothing new
   * was stored, the state in memory stays, because it may be ahead when storage is full.
   */
  #loadStored(): void {
    try {
      const value = this.#storage?.getItem(this.#key) ?? null;
      if (value === null || value === this.#lastStored) return;
      const stored = (JSON.parse(value) as { reviewed?: Record<string, unknown> } | null)?.reviewed;
      this.#lastStored = value;
      for (const [path, units] of this.#units) {
        const saved = stored?.[path];
        const known = Array.isArray(saved) ? saved : [];
        // After a push only unchanged hunks keep their fingerprint, so changed ones reopen here.
        this.#reviewed.set(path, new Set(units.filter((unit) => known.includes(unit))));
      }
    } catch {
      // Blocked or damaged storage must not stop the review.
    }
  }

  /** Marks for hunks of another revision, which a tab opened before or after a push has saved. */
  #unknownMarks(): StoredReview['reviewed'] {
    const stored = JSON.parse(this.#lastStored ?? 'null') as Partial<StoredReview> | null;
    // Without a prototype, because a file can be called `constructor`.
    const unknown = Object.create(null) as StoredReview['reviewed'];
    for (const [path, units] of Object.entries(stored?.reviewed ?? {})) {
      const known = this.#units.get(path) ?? [];
      const others = Array.isArray(units) ? units.filter((unit) => !known.includes(unit)) : [];
      if (others.length > 0) unknown[path] = others;
    }
    return unknown;
  }

  #write(): void {
    try {
      const reviewed = this.#unknownMarks();
      for (const [path, units] of this.#reviewed) {
        if (units.size > 0) reviewed[path] = [...(reviewed[path] ?? []), ...units];
      }
      const review: StoredReview = { headSha: this.#changeSet.headSha, reviewed };
      const value = JSON.stringify(review);
      this.#storage?.setItem(this.#key, value);
      this.#lastStored = value;
    } catch {
      // Storage can be full or blocked; the review still works for this page view.
    }
  }
}
