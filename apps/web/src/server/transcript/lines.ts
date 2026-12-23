import { and, asc, desc, eq, sql, type SQLWrapper } from "drizzle-orm";
import type { BoardLine } from "../../shared/room";
import type { Lesson } from "../people/access";
import type { Db } from "../db/client";
import { lines, turns } from "../db/schema";
import { notFound, Refused } from "../errors";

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
 * Whether a turn holds a line. A line is in the turn that holds its middle, since
 * people start to talk just before the click that starts a turn. Turns hold
 * clock times, and lines count from the lesson's start.
 */
function heldBy(
  lesson: Lesson,
  turn: { startedAt: number | SQLWrapper; endedAt: number | null | SQLWrapper },
) {
  const middle = sql`${lesson.startedAt} + (${lines.startMs} + ${lines.endMs}) / 2`;
  return and(
    eq(lines.lessonId, lesson.id),
    sql`${middle} >= ${turn.startedAt}`,
    sql`(${turn.endedAt} is null or ${middle} < ${turn.endedAt})`,
  );
}

/** The lines said in a turn. */
export async function turnLines(
  db: Db,
  lesson: Lesson,
  turn: { startedAt: number; endedAt: number | null },
): Promise<BoardLine[]> {
  return db.select(boardColumns).from(lines).where(heldBy(lesson, turn)).orderBy(lines.startMs, lines.ord);
}

/**
 * The ids of the lines said in each turn of the lesson, by turn. They are worked
 * out on each read, because the recorded transcript replaces the live lines.
 */
export async function lineIdsByTurn(db: Db, lesson: Lesson): Promise<Map<string, string[]>> {
  const rows = await db
    .select({ turnId: turns.id, lineId: lines.id })
    .from(turns)
    .innerJoin(lines, heldBy(lesson, turns))
    .where(eq(turns.lessonId, lesson.id))
    .orderBy(asc(lines.ord));
  const byTurn = new Map<string, string[]>();
  for (const { turnId, lineId } of rows) byTurn.set(turnId, [...(byTurn.get(turnId) ?? []), lineId]);
  return byTurn;
}
