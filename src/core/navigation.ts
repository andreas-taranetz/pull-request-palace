import type { FileChange } from './model';
import type { ReviewState } from './review';

/** A hunk within a file. Files without hunks have a single stop at index 0. */
export interface Position {
  path: string;
  hunk: number;
}

export type Direction = 1 | -1;

const stops = (files: readonly FileChange[]): Position[] =>
  files.flatMap(({ path, hunks }) =>
    Array.from({ length: Math.max(1, hunks.length) }, (_, hunk) => ({ path, hunk })),
  );

/** Moves one hunk, crossing file boundaries. Returns null at either end. */
export function moveHunk(
  files: readonly FileChange[],
  current: Position,
  direction: Direction,
): Position | null {
  const all = stops(files);
  const index = all.findIndex((stop) => stop.path === current.path && stop.hunk === current.hunk);
  return all[index + direction] ?? null;
}

/** Moves to the first hunk of the neighbouring file. Returns null at either end. */
export function moveFile(
  files: readonly FileChange[],
  current: Position,
  direction: Direction,
): Position | null {
  const file = files[files.findIndex(({ path }) => path === current.path) + direction];
  return file ? { path: file.path, hunk: 0 } : null;
}

export function firstUnreviewed(
  files: readonly FileChange[],
  review: ReviewState,
): Position | null {
  return stops(files).find(({ path, hunk }) => !review.isReviewed(path, hunk)) ?? null;
}
