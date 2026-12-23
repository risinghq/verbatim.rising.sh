import { and, desc, eq, gte, lt, sql } from "drizzle-orm";
import type { BoardLine } from "@verbatim/contract";
import type { Lesson } from "./access";
import type { Db } from "./db/client";
import { lines } from "./db/schema";
import { notFound, Refused } from "./errors";

export type Line = typeof lines.$inferSelect;

/** A transcript line of this lesson. */
export async function lessonLine(db: Db, lesson: Lesson, lineId: string): Promise<Line> {
  const line = await db.select().from(lines).where(eq(lines.id, lineId)).get();
  if (!line) throw notFound("Transcript line not found");
  if (line.lessonId !== lesson.id) throw new Refused("That transcript line belongs to a different lesson");
  return line;
}

const boardColumns = {
  id: lines.id,
  speakerId: lines.speakerId,
  speakerLabel: lines.speakerLabel,
  text: lines.text,
  startMs: lines.startMs,
};

/** The last lines said, oldest first. */
export async function recentLines(db: Db, lesson: Lesson, limit: number): Promise<BoardLine[]> {
  const recent = await db
    .select(boardColumns)
    .from(lines)
    .where(eq(lines.lessonId, lesson.id))
    .orderBy(desc(lines.startMs))
    .limit(limit);
  return recent.toReversed();
}

/**
 * The lines said in a turn. A line is in the turn that holds its middle, since
 * people start to talk just before the click that starts a turn. Turns hold
 * clock times, and lines count from the lesson's start.
 */
export async function turnLines(
  db: Db,
  lesson: Lesson,
  turn: { startedAt: number; endedAt: number | null },
): Promise<BoardLine[]> {
  const middle = sql<number>`(${lines.startMs} + ${lines.endMs}) / 2`;
  const window = [eq(lines.lessonId, lesson.id), gte(middle, turn.startedAt - lesson.startedAt)];
  if (turn.endedAt !== null) window.push(lt(middle, turn.endedAt - lesson.startedAt));
  return db
    .select(boardColumns)
    .from(lines)
    .where(and(...window))
    .orderBy(lines.startMs, lines.ord);
}
