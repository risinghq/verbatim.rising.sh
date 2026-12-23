import type { AnnotationType } from "./notes";

/**
 * One sample of a pen stroke: x and y from the anchor word's top-left corner,
 * in units of that word's line height, then pressure from 0 to 1. Em-like
 * units keep a mark on its word at any text size or line width.
 */
export type InkPoint = [x: number, y: number, pressure: number];

export const MAX_INK_POINTS = 2000;

/** How far a point may sit from its anchor word, in line heights. */
export const MAX_INK_REACH = 40;

export type InkStrokeView = {
  id: string;
  lineId: string;
  /** The anchor word's range in the line text. */
  charStart: number;
  charEnd: number;
  type: AnnotationType;
  points: InkPoint[];
  isOwn: boolean;
};
