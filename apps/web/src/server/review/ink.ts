import { asc, eq } from "drizzle-orm";
import { MAX_INK_POINTS, MAX_INK_REACH, type InkPoint, type InkStrokeView } from "../../shared/ink";
import type { AnnotationType } from "../../shared/notes";
import { liveLesson } from "../people/access";
import type { Db } from "../db/client";
import { inkStrokes } from "../db/schema";
import { forbidden, notFound, Refused } from "../errors";
import { lessonLine } from "../transcript/lines";
import type { User } from "../people/users";

export type NewStroke = {
  lineId: string;
  charStart: number;
  charEnd: number;
  type: AnnotationType;
  points: InkPoint[];
};

type Stroke = typeof inkStrokes.$inferSelect;

/** Two decimals of a line height is under a pixel at any text size, and halves the stored JSON. */
const round = (value: number) => Math.round(value * 100) / 100;

function normalizePoints(points: InkPoint[]): InkPoint[] {
  if (points.length === 0) throw new Refused("A stroke needs at least one point");
  if (points.length > MAX_INK_POINTS) {
    throw new Refused(`A stroke cannot have more than ${MAX_INK_POINTS} points`);
  }
  return points.map(([x, y, pressure]) => {
    if (![x, y, pressure].every(Number.isFinite)) throw new Refused("A stroke point must be a number");
    if (Math.abs(x) > MAX_INK_REACH || Math.abs(y) > MAX_INK_REACH) {
      throw new Refused("A stroke strays too far from its word");
    }
    return [round(x), round(y), round(Math.min(1, Math.max(0, pressure)))];
  });
}

/** Saves a mark on the transcript of a current-pair lesson, anchored to a word of one line. */
export async function addStroke(
  db: Db,
  user: User,
  lessonId: string,
  input: NewStroke,
): Promise<InkStrokeView> {
  const lesson = await liveLesson(db, user, lessonId);
  const line = await lessonLine(db, lesson, input.lineId);
  const { charStart, charEnd } = input;
  if (charStart < 0 || charEnd > line.text.length || charStart >= charEnd) {
    throw new Refused("That word is outside the transcript line");
  }
  const points = normalizePoints(input.points);
  const id = crypto.randomUUID();
  await db.insert(inkStrokes).values({
    id,
    lessonId: lesson.id,
    lineId: line.id,
    charStart,
    charEnd,
    type: input.type,
    points: JSON.stringify(points),
    authorId: user.id,
    createdAt: Date.now(),
  });
  return { id, lineId: line.id, charStart, charEnd, type: input.type, points, isOwn: true };
}

/** Only the author erases a mark, and only while the lesson belongs to the current pair. */
export async function removeStroke(db: Db, user: User, strokeId: string): Promise<void> {
  const stroke = await db.select().from(inkStrokes).where(eq(inkStrokes.id, strokeId)).get();
  if (!stroke) throw notFound("Mark not found");
  await liveLesson(db, user, stroke.lessonId);
  if (stroke.authorId !== user.id) throw forbidden("That mark was drawn by someone else");
  await db.delete(inkStrokes).where(eq(inkStrokes.id, stroke.id));
}

export const lessonStrokes = (db: Db, lessonId: string) =>
  db.select().from(inkStrokes).where(eq(inkStrokes.lessonId, lessonId)).orderBy(asc(inkStrokes.createdAt));

export const strokeView = (stroke: Stroke, editable: boolean, userId: string): InkStrokeView => ({
  id: stroke.id,
  lineId: stroke.lineId,
  charStart: stroke.charStart,
  charEnd: stroke.charEnd,
  type: stroke.type,
  points: JSON.parse(stroke.points) as InkPoint[],
  isOwn: editable && stroke.authorId === userId,
});
