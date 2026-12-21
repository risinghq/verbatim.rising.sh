import { and, eq, isNull } from "drizzle-orm";
import type { EarlierTake, QuestionView, SessionBoard } from "@verbatim/contract";
import { liveLesson, ownCard, requireTutor, type Lesson } from "./access";
import { agendaOf, MAX_AGENDA_ITEMS } from "./agenda";
import { drillCard, dueChoices } from "./cards";
import type { Db } from "./db/client";
import { agendaItems, annotations, lines, questions, turns } from "./db/schema";
import { notFound, Refused } from "./errors";
import { lessonStrokes, strokeView } from "./ink";
import { listQuestions, tagAnswer } from "./interview";
import { boardLines } from "./live";
import {
  annotationView,
  lessonAnnotations,
  lessonSegments,
  lessonTurns,
  segmentView,
  turnView,
} from "./review";
import type { User } from "./users";

/** Enough earlier takes to compare side by side without crowding the board. */
const EARLIER_TAKES = 3;

/** What the room shows next to the call: the agenda, the turns so far, and the tutor's bank. */
export async function sessionBoard(db: Db, user: User, lessonId: string): Promise<SessionBoard> {
  const lesson = await liveLesson(db, user, lessonId);
  const tutor = lesson.tutorId === user.id;
  const [agenda, rows, bank, due] = await Promise.all([
    agendaOf(db, user, lesson.id, true),
    lessonTurns(db, lesson.id),
    tutor ? listQuestions(db) : Promise.resolve([]),
    tutor ? dueChoices(db, lesson) : Promise.resolve([]),
  ]);
  // Starting a turn closes the open one, so the last turn is the open one when there is one.
  const focus = rows.at(-1);
  const drilled = agenda.find((item) => item.id === focus?.agendaItemId)?.cardId;
  const takes = rows
    .filter((row) => row.agendaItemId === focus?.agendaItemId)
    .map((turn, index) => ({ turn, number: index + 1 }))
    .slice(0, -1)
    .slice(-EARLIER_TAKES)
    .toReversed();
  const [current, earlier] = await Promise.all([
    boardLines(db, lesson, focus),
    Promise.all(
      takes.map(async ({ turn, number }): Promise<EarlierTake> => ({
        turnId: turn.id,
        number,
        lines: await boardLines(db, lesson, turn),
      })),
    ),
  ]);
  const shown = new Set(current.map((line) => line.id));
  // Earlier takes show their notes but take no ink and give no rubric answer.
  const noted = new Set([...shown, ...earlier.flatMap((take) => take.lines.map((line) => line.id))]);
  const [notes, strokes, tagged, card] = await Promise.all([
    lessonAnnotations(db, lesson.id),
    lessonStrokes(db, lesson.id),
    lessonSegments(db, lesson.id),
    focus && drilled ? drillCard(db, drilled, focus, tutor) : Promise.resolve(null),
  ]);
  const answer = tagged.find((row) => shown.has(row.segment.startLineId));
  return {
    agenda,
    turns: rows.map(turnView),
    lines: current,
    earlier,
    annotations: notes
      .filter((row) => noted.has(row.annotation.lineId))
      .map((row) => annotationView(row, true, user.id)),
    ink: strokes
      .filter((stroke) => shown.has(stroke.lineId))
      .map((stroke) => strokeView(stroke, true, user.id)),
    answer: answer ? segmentView(answer) : null,
    bank: bank.map((q): QuestionView => ({
      id: q.id,
      topic: q.topic,
      difficulty: q.difficulty,
      prompt: q.prompt,
      tags: q.tags,
    })),
    card,
    due,
    viewerRole: tutor ? "tutor" : "student",
    ended: lesson.status !== "recording",
  };
}

async function roomLesson(db: Db, user: User, lessonId: string): Promise<Lesson> {
  const lesson = await liveLesson(db, user, lessonId);
  if (lesson.status !== "recording") throw new Refused("Turns run only while the room is open", 409);
  return lesson;
}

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
  const lesson = await roomLesson(db, user, lessonId);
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

/** Closes the lesson's open turn, if any. */
export async function endTurn(db: Db, user: User, lessonId: string): Promise<void> {
  const lesson = await liveLesson(db, user, lessonId);
  await closeOpenTurn(db, lesson);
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
async function tagAnswers(db: Db, lesson: Lesson, closed: readonly (typeof turns.$inferSelect)[]) {
  for (const turn of closed) {
    const item = await db
      .select({ questionId: agendaItems.questionId })
      .from(agendaItems)
      .where(eq(agendaItems.id, turn.agendaItemId))
      .get();
    if (!item?.questionId) continue;
    await tagAnswer(db, lesson, item.questionId, await boardLines(db, lesson, turn));
  }
}

/** The tutor puts a bank question on the agenda. The topic copies the prompt and keeps the link. */
export async function addBankQuestion(
  db: Db,
  user: User,
  lessonId: string,
  questionId: string,
): Promise<{ id: string }> {
  requireTutor(user);
  const lesson = await liveLesson(db, user, lessonId);
  const question = await db.select().from(questions).where(eq(questions.id, questionId)).get();
  if (!question) throw notFound("Question not found");
  return addLinkedTopic(db, user, lesson, question.prompt, { questionId: question.id });
}

/** The tutor puts one of the student's review cards on the agenda. The topic copies the noted line. */
export async function addCard(db: Db, user: User, lessonId: string, cardId: string): Promise<{ id: string }> {
  requireTutor(user);
  const lesson = await liveLesson(db, user, lessonId);
  const { card } = await ownCard(db, user, cardId);
  if (card.studentId !== lesson.studentId) throw notFound("Review card not found");
  const noted = await db
    .select({ text: lines.text })
    .from(annotations)
    .innerJoin(lines, eq(lines.id, annotations.lineId))
    .where(eq(annotations.id, card.annotationId))
    .get();
  if (!noted) throw notFound("Review card not found");
  return addLinkedTopic(db, user, lesson, noted.text, { cardId: card.id });
}

/** Adds a topic that points at a bank question or a card, or returns the one already there. */
async function addLinkedTopic(
  db: Db,
  user: User,
  lesson: Lesson,
  text: string,
  link: { questionId: string } | { cardId: string },
): Promise<{ id: string }> {
  const sameLink =
    "cardId" in link ? eq(agendaItems.cardId, link.cardId) : eq(agendaItems.questionId, link.questionId);
  const existing = await db
    .select({ id: agendaItems.id })
    .from(agendaItems)
    .where(and(eq(agendaItems.lessonId, lesson.id), sameLink))
    .get();
  if (existing) return existing;
  const count = await db.$count(agendaItems, eq(agendaItems.lessonId, lesson.id));
  if (count >= MAX_AGENDA_ITEMS)
    throw new Refused(`A lesson can hold at most ${MAX_AGENDA_ITEMS} agenda items`);
  const id = crypto.randomUUID();
  await db.insert(agendaItems).values({
    id,
    lessonId: lesson.id,
    authorId: user.id,
    kind: "topic",
    text,
    body: null,
    ...link,
    createdAt: Date.now(),
  });
  return { id };
}
