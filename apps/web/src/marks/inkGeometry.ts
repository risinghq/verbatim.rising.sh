import { getStroke } from "perfect-freehand";
import type { InkPoint, InkStrokeView } from "../shared/ink";
import type { AnnotationType } from "../shared/notes";
import { NOTE_TYPES, type Tone } from "../lib/labels";
import { charRange, type TextRange, wordRanges } from "../lib/textRange";

/** A place on the ink surface, in pixels from its corner. */
export type Point = [x: number, y: number, pressure: number];
export type Drawn = { id: string; own: boolean; tone: Tone; d: string };
type Anchor = { lineId: string; range: TextRange; rect: DOMRect };

/** Pen width, in line heights, so a mark keeps its weight at any text size. */
const PEN = 0.2;

/** The stroke to save: anchored to the word nearest its centre, in that word's line heights. */
export function anchored(node: HTMLElement, points: Point[], type: AnnotationType) {
  const origin = node.getBoundingClientRect();
  const centreX = points.reduce((sum, [x]) => sum + x, 0) / points.length + origin.left;
  const centreY = points.reduce((sum, [, y]) => sum + y, 0) / points.length + origin.top;
  const anchor = nearestWord(node, centreX, centreY);
  if (!anchor) return null;
  const left = anchor.rect.left - origin.left;
  const top = anchor.rect.top - origin.top;
  const size = anchor.rect.height;
  return {
    lineId: anchor.lineId,
    charStart: anchor.range.start,
    charEnd: anchor.range.end,
    type,
    points: points.map(([x, y, pressure]): InkPoint => [(x - left) / size, (y - top) / size, pressure]),
  };
}

/** A saved stroke in surface pixels, or nothing when its word is not on screen. */
export function place(node: HTMLElement, stroke: InkStrokeView): Drawn[] {
  const line = node.querySelector<HTMLElement>(`[data-line="${CSS.escape(stroke.lineId)}"]`);
  const rect =
    line && charRange(line, { start: stroke.charStart, end: stroke.charEnd })?.getBoundingClientRect();
  if (!rect || rect.height === 0) return [];
  const origin = node.getBoundingClientRect();
  const left = rect.left - origin.left;
  const top = rect.top - origin.top;
  const points = stroke.points.map(([x, y, pressure]): Point => [
    left + x * rect.height,
    top + y * rect.height,
    pressure,
  ]);
  return [
    {
      id: stroke.id,
      own: stroke.isOwn,
      tone: NOTE_TYPES[stroke.type].tone,
      d: outline(points, rect.height, true),
    },
  ];
}

export function nearestWord(node: HTMLElement, x: number, y: number): Anchor | null {
  let best: Anchor | null = null;
  let bestDistance = Infinity;
  for (const line of node.querySelectorAll<HTMLElement>("[data-line]")) {
    const lineId = line.dataset.line;
    // A word is never nearer than the line that holds it.
    if (!lineId || distance(line.getBoundingClientRect(), x, y) >= bestDistance) continue;
    for (const range of wordRanges(line.textContent ?? "")) {
      const rect = charRange(line, range)?.getBoundingClientRect();
      if (!rect) continue;
      const away = distance(rect, x, y);
      if (away < bestDistance) {
        bestDistance = away;
        best = { lineId, range, rect };
      }
    }
  }
  return best;
}

const distance = (rect: DOMRect, x: number, y: number) =>
  Math.hypot(Math.max(rect.left - x, 0, x - rect.right), Math.max(rect.top - y, 0, y - rect.bottom));

export function outline(points: Point[], lineHeight: number, last: boolean): string {
  if (points.length === 0) return "";
  const shape = getStroke(points, {
    size: PEN * lineHeight,
    thinning: 0.5,
    smoothing: 0.5,
    streamline: 0.5,
    simulatePressure: false,
    last,
  });
  return svgPath(shape);
}

const average = (a: number, b: number) => (a + b) / 2;

/** The outline as SVG path data, with quadratic curves through the midpoints (perfect-freehand's helper). */
function svgPath(shape: number[][]): string {
  const at = (index: number) => shape[index] ?? [0, 0];
  if (shape.length < 4) return "";
  const [a, b, c] = [at(0), at(1), at(2)];
  let d = `M${fixed(a[0])},${fixed(a[1])} Q${fixed(b[0])},${fixed(b[1])} ${fixed(average(b[0] ?? 0, c[0] ?? 0))},${fixed(average(b[1] ?? 0, c[1] ?? 0))} T`;
  for (let index = 2; index < shape.length - 1; index++) {
    const [from, to] = [at(index), at(index + 1)];
    d += `${fixed(average(from[0] ?? 0, to[0] ?? 0))},${fixed(average(from[1] ?? 0, to[1] ?? 0))} `;
  }
  return `${d}Z`;
}

const fixed = (value: number | undefined) => (value ?? 0).toFixed(2);
