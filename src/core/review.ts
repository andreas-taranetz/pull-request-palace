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
export function reviewUnits(file: FileChange, headSha: string): string[] {
  if (file.hunks.length > 0) return file.hunks.map((hunk) => hunk.fingerprint);
  return [`file:${file.status}:${file.previousPath ?? ''}:${file.contentId ?? headSha}`];
}

/** Tracks reviewed hunks. File state is always derived, so the two can never disagree. */
export class ReviewState {
  readonly #changeSet: ChangeSet;
  readonly #storage: ReviewStorage | null;
  readonly #units = new Map<string, string[]>();
  readonly #reviewed = new Map<string, Set<string>>();

  constructor(changeSet: ChangeSet, storage: ReviewStorage | null = null) {
    this.#changeSet = changeSet;
    this.#storage = storage;
    const stored = this.#read();
    for (const file of changeSet.files) {
      const units = reviewUnits(file, changeSet.headSha);
      const saved = stored[file.path];
      const known = Array.isArray(saved) ? saved : [];
      this.#units.set(file.path, units);
      // After a push only unchanged hunks keep their fingerprint, so changed ones reopen here.
      this.#reviewed.set(file.path, new Set(units.filter((unit) => known.includes(unit))));
    }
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
    if (reviewed) this.#reviewed.get(path)!.add(unit);
    else this.#reviewed.get(path)!.delete(unit);
    this.#write();
  }

  setFileReviewed(path: string, reviewed: boolean): void {
    const units = this.#units.get(path);
    if (!units) return;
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

  #read(): Record<string, unknown> {
    try {
      const stored = JSON.parse(this.#storage?.getItem(this.#key) ?? 'null') as unknown;
      const reviewed = (stored as { reviewed?: unknown } | null)?.reviewed;
      return reviewed && typeof reviewed === 'object' ? (reviewed as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  }

  #write(): void {
    const reviewed: StoredReview['reviewed'] = {};
    for (const [path, units] of this.#reviewed) if (units.size > 0) reviewed[path] = [...units];
    try {
      const value: StoredReview = { headSha: this.#changeSet.headSha, reviewed };
      this.#storage?.setItem(this.#key, JSON.stringify(value));
    } catch {
      // Storage can be full or blocked; the review still works for this page view.
    }
  }
}
