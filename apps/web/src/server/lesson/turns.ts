import { and, asc, eq, isNull } from "drizzle-orm";
import type { TurnView } from "../../shared/room";
import { liveLesson, type Lesson } from "../people/access";
import type { Db } from "../db/client";
import { agendaItems, turns } from "../db/schema";
import { notFound, Refused } from "../errors";
import { tagAnswer } from "../review/interview";
import { turnLines } from "../transcript/lines";
import type { User } from "../people/users";

export type Turn = typeof turns.$inferSelect;

export const lessonTurns = (db: Db, lessonId: string): Promise<Turn[]> =>
  db.select().from(turns).where(eq(turns.lessonId, lessonId)).orderBy(asc(turns.startedAt));

export const turnView = (turn: Turn): TurnView => ({
  id: turn.id,
  agendaItemId: turn.agendaItemId,
  startedBy: turn.startedBy,
  startedAt: turn.startedAt,
  endedAt: turn.endedAt,
});

/**
 * Either person starts any agenda item, in any order. Starting one closes the
 * turn that was open, so the pair is always on at most one question.
 */
export async function startTurn(
  db: Db,
  user: User,
  lessonId: string,
  agendaItemId: string,
): Promise<{ id: string }> {
  const lesson = await liveLesson(db, user, lessonId);
  if (lesson.status !== "recording") throw new Refused("Turns run only while the room is open", 409);
  const item = await db
    .select({ id: agendaItems.id })
    .from(agendaItems)
    .where(and(eq(agendaItems.id, agendaItemId), eq(agendaItems.lessonId, lesson.id)))
    .get();
  if (!item) throw notFound("Agenda item not found in this lesson");
  const id = crypto.randomUUID();
  const now = Date.now();
  const [closed] = await db.batch([
    closeTurns(db, lesson.id, now),
    db
      .insert(turns)
      .values({ id, lessonId: lesson.id, agendaItemId: item.id, startedBy: user.id, startedAt: now }),
  ]);
  await tagAnswers(db, lesson, closed);
  return { id };
}

export async function endTurn(db: Db, user: User, lessonId: string): Promise<void> {
  await closeOpenTurn(db, await liveLesson(db, user, lessonId));
}

export async function closeOpenTurn(db: Db, lesson: Lesson): Promise<void> {
  await tagAnswers(db, lesson, await closeTurns(db, lesson.id, Date.now()));
}

const closeTurns = (db: Db, lessonId: string, now: number) =>
  db
    .update(turns)
    .set({ endedAt: now })
    .where(and(eq(turns.lessonId, lessonId), isNull(turns.endedAt)))
    .returning();

/**
 * A closed turn on a bank question becomes a tagged answer, so the rubric has
 * a segment to sit on. A free topic has no question and stays untagged.
 */
async function tagAnswers(db: Db, lesson: Lesson, closed: readonly Turn[]) {
  for (const turn of closed) {
    const item = await db
      .select({ questionId: agendaItems.questionId })
      .from(agendaItems)
      .where(eq(agendaItems.id, turn.agendaItemId))
      .get();
    if (!item?.questionId) continue;
    await tagAnswer(db, lesson, item.questionId, await turnLines(db, lesson, turn));
  }
}
