import type { DiffLine, FileChange, FileStatus, Hunk } from './model';

const HUNK_HEADER = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@ ?(.*)$/;

/** FNV-1a. Good enough to recognise an unchanged hunk; not a security boundary. */
function hash(text: string): string {
  let value = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    value = Math.imul(value ^ text.charCodeAt(i), 0x01000193);
  }
  return (value >>> 0).toString(16).padStart(8, '0');
}

/** `rawLines` has the unparsed lines per hunk, which still show a change of line endings. */
function addFingerprints(hunks: Hunk[], rawLines: string[][]): void {
  const seen = new Map<string, number>();
  for (const [index, hunk] of hunks.entries()) {
    const text = rawLines[index]!.join('\n');
    const base = `${hash(text)}-${text.length.toString(36)}`;
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    hunk.fingerprint = count === 0 ? base : `${base}-${count}`;
  }
}

/** Parses the hunks of one file's unified diff. Anything before the first `@@` is ignored. */
export function parsePatch(patch: string): Hunk[] {
  const hunks: Hunk[] = [];
  const rawLines: string[][] = [];
  let hunk: Hunk | undefined;
  let oldNumber = 0;
  let newNumber = 0;
  let oldEnd = 0;
  let newEnd = 0;

  for (const raw of patch.split('\n')) {
    if (hunk && raw.startsWith('\\')) {
      const last = hunk.lines.at(-1);
      if (last) last.noNewlineAtEnd = true;
      rawLines.at(-1)!.push('\\');
      continue;
    }

    // Counting lines, rather than matching prefixes, keeps content such as "--- a" inside its hunk.
    if (hunk && (oldNumber < oldEnd || newNumber < newEnd)) {
      const line: DiffLine = {
        kind: raw[0] === '+' ? 'addition' : raw[0] === '-' ? 'deletion' : 'context',
        text: raw.slice(1).replace(/\r$/, ''),
        oldNumber: raw[0] === '+' ? null : oldNumber++,
        newNumber: raw[0] === '-' ? null : newNumber++,
      };
      hunk.lines.push(line);
      rawLines.at(-1)!.push(raw);
      continue;
    }

    const header = HUNK_HEADER.exec(raw.replace(/\r$/, ''));
    if (!header) continue;
    hunk = {
      fingerprint: '',
      oldStart: Number(header[1]),
      oldLines: Number(header[2] ?? 1),
      newStart: Number(header[3]),
      newLines: Number(header[4] ?? 1),
      section: header[5] ?? '',
      lines: [],
    };
    oldNumber = hunk.oldStart;
    newNumber = hunk.newStart;
    oldEnd = oldNumber + hunk.oldLines;
    newEnd = newNumber + hunk.newLines;
    hunks.push(hunk);
    rawLines.push([]);
  }

  addFingerprints(hunks, rawLines);
  return hunks;
}

const countLines = (hunks: Hunk[], kind: DiffLine['kind']): number =>
  hunks.reduce((sum, hunk) => sum + hunk.lines.filter((line) => line.kind === kind).length, 0);

function parseFile(block: string): FileChange {
  const headerEnd = block.search(/^@@ /m);
  const header = headerEnd === -1 ? block : block.slice(0, headerEnd);
  const field = (pattern: RegExp): string | undefined => pattern.exec(header)?.[1];

  const path = field(/^diff --git a\/.+ b\/(.+)$/m);
  if (!path) throw new Error('Malformed diff: missing file header');

  const previousPath = field(/^(?:rename|copy) from (.+)$/m);
  let status: FileStatus = 'modified';
  if (/^new file mode/m.test(header)) status = 'added';
  else if (/^deleted file mode/m.test(header)) status = 'removed';
  else if (/^rename from/m.test(header)) status = 'renamed';
  else if (/^copy from/m.test(header)) status = 'copied';

  const hunks = headerEnd === -1 ? [] : parsePatch(block.slice(headerEnd));
  const file: FileChange = {
    path,
    status,
    additions: countLines(hunks, 'addition'),
    deletions: countLines(hunks, 'deletion'),
    hunks,
  };
  if (previousPath) file.previousPath = previousPath;
  const contentId = field(/^index [\da-f]+\.\.([\da-f]+)/m);
  if (contentId) file.contentId = contentId;
  if (hunks.length === 0) {
    if (/^Binary files /m.test(header)) file.noPatchReason = 'binary';
    else file.noPatchReason = status === 'renamed' ? 'rename-only' : 'unavailable';
  }
  return file;
}

/** Parses a complete `git diff` covering any number of files. */
export function parseGitDiff(diff: string): FileChange[] {
  return diff
    .split(/^(?=diff --git )/m)
    .filter((block) => block.startsWith('diff --git '))
    .map(parseFile);
}
