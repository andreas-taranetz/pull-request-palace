import { groupFiles } from '../core/grouping';
import type { ChangeSet, FileChange } from '../core/model';

const SVG = 'http://www.w3.org/2000/svg';
const HALF_ARC = (70 * Math.PI) / 180;
const CLUSTER_GAP = 0.9;
const VIEWER_DISTANCE = 0.45;
const WALL_HEIGHT = 0.62;
const SCALE = 520;

function polygon(corners: [number, number][], className: string): SVGPolygonElement {
  const element = document.createElementNS(SVG, 'polygon');
  element.setAttribute(
    'points',
    corners.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' '),
  );
  element.setAttribute('class', className);
  return element;
}

/** Projects a point on the curved wall. `height` runs from 0 (top) to 1 (bottom). */
function project(angle: number, height: number): [number, number] {
  const depth = Math.cos(angle) + VIEWER_DISTANCE;
  return [(Math.sin(angle) / depth) * SCALE, (((height - 0.5) * WALL_HEIGHT) / depth) * SCALE];
}

function hunkBands(file: FileChange): { top: number; bottom: number; className: string }[] {
  const end = Math.max(...file.hunks.map((hunk) => hunk.oldStart + hunk.lines.length), 40);
  return file.hunks.map((hunk) => {
    const top = Math.min(hunk.oldStart / end, 0.97);
    const added = hunk.lines.some((line) => line.kind === 'addition');
    const deleted = hunk.lines.some((line) => line.kind === 'deletion');
    return {
      top,
      bottom: Math.min(1, top + Math.max(0.03, hunk.lines.length / end)),
      className: added && deleted ? 'arc-changed' : added ? 'arc-added' : 'arc-removed',
    };
  });
}

/** A still picture of the review arc: one spine per file, one coloured band per hunk. */
export function createArcPicture(changeSet: ChangeSet): SVGSVGElement {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '-620 -206 1240 412');
  svg.setAttribute('class', 'arc');
  svg.setAttribute('aria-hidden', 'true');

  const groups = groupFiles(changeSet.files);
  const slots = changeSet.files.length + (groups.length - 1) * CLUSTER_GAP;
  const slotAngle = (HALF_ARC * 2) / slots;
  let angle = -HALF_ARC;

  for (const group of groups) {
    for (const file of group.files) {
      const left = angle + slotAngle * 0.1;
      const right = angle + slotAngle * 0.9;
      const quad = (top: number, bottom: number, className: string) =>
        polygon(
          [project(left, top), project(right, top), project(right, bottom), project(left, bottom)],
          className,
        );
      svg.append(quad(0, 1, 'arc-spine'));
      for (const band of hunkBands(file)) svg.append(quad(band.top, band.bottom, band.className));
      angle += slotAngle;
    }
    angle += slotAngle * CLUSTER_GAP;
  }
  return svg;
}
