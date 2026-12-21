import {
  and,
  asc,
  eq,
  gt,
  inArray,
  isNotNull,
  lte,
  notInArray,
  sql,
  type SQL,
  type SQLWrapper,
} from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import {
  applyReview,
  cardStage,
  DAY_MS,
  newCardState,
  type AudioRef,
  type CardDeck,
  type DeckCard,
  type DrillCard,
  type DueCard,
  type DueChoice,
  type Grade,
  type ReviewQueue,
  type RetryView,
  type ScheduledState,
} from "@verbatim/contract";
import { ownCard, ownLesson, type Lesson } from "./access";
import { modelTake } from "./annotations";
import type { Db } from "./db/client";
import { agendaItems, annotations, cards, lessons, lines, retries, retryScores, users } from "./db/schema";
import type { User } from "./users";

/** How far ahead the queue counts cards coming due. */
const UPCOMING_WINDOW_DAYS = 7;

/** How many due cards the room offers at once. */
const MAX_DUE_CHOICES = 20;

export const lessonAudioUrl = (lessonId: string) => `/api/lessons/${lessonId}/audio`;
export const retryAudioUrl = (retryId: string) => `/api/retries/${retryId}/audio`;

export function lessonAudio(lesson: {
  id: string;
  audioKey: string | null;
  audioDurationMs: number | null;
  audioOffsetMs: number | null;
}): AudioRef | null {
  if (lesson.audioKey === null) return null;
  return {
    url: lessonAudioUrl(lesson.id),
    durationMs: lesson.audioDurationMs,
    offsetMs: lesson.audioOffsetMs ?? 0,
  };
}

/** A student studies their own queue; a tutor sees their paired student's. */
const queueOwner = (user: User): string | null => (user.role === "student" ? user.id : user.partnerId);

/**
 * The retries on the given cards, oldest first, each with its score.
 * `cardIds` is a subquery rather than a list so D1 stays under its bound-parameter cap.
 */
export async function retriesFor(db: Db, cardIds: SQLWrapper): Promise<Map<string, RetryView[]>> {
  const rows = await db
    .select({ retry: retries, score: retryScores })
    .from(retries)
    .leftJoin(retryScores, eq(retryScores.retryId, retries.id))
    .where(inArray(retries.cardId, cardIds))
    .orderBy(asc(retries.createdAt));
  const byCard = new Map<string, RetryView[]>();
  for (const { retry, score } of rows) {
    const view: RetryView = {
      id: retry.id,
      url: retryAudioUrl(retry.id),
      durationMs: retry.durationMs,
      createdAt: retry.createdAt,
      recordedBy: retry.recordedBy,
      score: score && {
        status: score.status,
        expectedText: score.expectedText,
        score: score.score,
        transcript: score.transcript,
        words: score.words ?? [],
        error: score.error,
      },
    };
    byCard.set(retry.cardId, [...(byCard.get(retry.cardId) ?? []), view]);
  }
  return byCard;
}

const author = alias(users, "author");
const tutor = alias(users, "tutor");
const student = alias(users, "student");

async function selectDeckCards(db: Db, where: SQL): Promise<DeckCard[]> {
  const rows = await db
    .select({
      card: cards,
      annotation: annotations,
      authorName: author.name,
      line: lines,
      lesson: lessons,
      tutorName: tutor.name,
      studentName: student.name,
    })
    .from(cards)
    .innerJoin(annotations, eq(annotations.id, cards.annotationId))
    .innerJoin(lines, eq(lines.id, annotations.lineId))
    .innerJoin(lessons, eq(lessons.id, cards.lessonId))
    .leftJoin(author, eq(author.id, annotations.authorId))
    .leftJoin(tutor, eq(tutor.id, lessons.tutorId))
    .leftJoin(student, eq(student.id, lessons.studentId))
    .where(where)
    .orderBy(asc(cards.dueAt), asc(lines.startMs));

  return rows.map(({ card, annotation, authorName, line, lesson, tutorName, studentName }) => ({
    id: card.id,
    dueAt: card.dueAt,
    interval: card.interval,
    ease: card.ease,
    repetitions: card.repetitions,
    lapses: card.lapses,
    lastReviewedAt: card.lastReviewedAt,
    lastGrade: card.lastGrade,
    annotation: {
      id: annotation.id,
      type: annotation.type,
      note: annotation.note,
      correction: annotation.correction,
      syllables: annotation.syllables,
      charStart: annotation.charStart,
      charEnd: annotation.charEnd,
      authorName,
      source: annotation.source,
      createdAt: annotation.createdAt,
      model: modelTake(annotation),
    },
    line: {
      text: line.text,
      startMs: line.startMs,
      endMs: line.endMs,
      speakerName:
        (line.speakerId === lesson.tutorId
          ? tutorName
          : line.speakerId === lesson.studentId
            ? studentName
            : null) ?? line.speakerLabel,
    },
    lesson: {
      id: lesson.id,
      title: lesson.title,
      startedAt: lesson.startedAt,
      audio: lessonAudio(lesson),
    },
  }));
}

export async function reviewQueue(db: Db, user: User): Promise<ReviewQueue | null> {
  const studentId = queueOwner(user);
  if (studentId === null) return null;
  const now = Date.now();
  const isDue = and(eq(cards.studentId, studentId), lte(cards.dueAt, now))!;
  const [baseCards, takes] = await Promise.all([
    selectDeckCards(db, isDue),
    retriesFor(db, db.select({ id: cards.id }).from(cards).where(isDue)),
  ]);

  const due: DueCard[] = baseCards.map((card) => ({
    ...card,
    retries: takes.get(card.id) ?? [],
  }));

  const horizon = now + UPCOMING_WINDOW_DAYS * DAY_MS;
  const ahead = await db
    .select({
      total: sql<number>`count(*)`,
      withinWeek: sql<number>`coalesce(sum(${cards.dueAt} <= ${horizon}), 0)`,
      nextDueAt: sql<number | null>`min(${cards.dueAt})`,
    })
    .from(cards)
    .where(and(eq(cards.studentId, studentId), gt(cards.dueAt, now)))
    .get();
  return {
    due,
    upcoming: {
      total: ahead?.total ?? 0,
      withinWeek: ahead?.withinWeek ?? 0,
      nextDueAt: ahead?.nextDueAt ?? null,
    },
  };
}

/** All cards in the student's deck (or one lesson's cards), with stage counts. */
export async function listDeck(db: Db, user: User, lessonId?: string): Promise<CardDeck> {
  const empty: CardDeck = {
    cards: [],
    counts: { total: 0, due: 0, newCards: 0, learning: 0, mature: 0 },
  };
  let where: SQL;
  if (lessonId) {
    const lesson = await ownLesson(db, user, lessonId);
    where = eq(cards.lessonId, lesson.id);
  } else {
    const studentId = queueOwner(user);
    if (studentId === null) return empty;
    where = eq(cards.studentId, studentId);
  }

  const all = await selectDeckCards(db, where);
  const now = Date.now();
  const counts = { total: all.length, due: 0, newCards: 0, learning: 0, mature: 0 };
  for (const card of all) {
    if (card.dueAt <= now) counts.due += 1;
    const stage = cardStage(card);
    if (stage === "new") counts.newCards += 1;
    else if (stage === "mature") counts.mature += 1;
    else counts.learning += 1;
  }
  return { cards: all, counts };
}

/** Cards due for the lesson's student from lessons with this tutor, longest due first. */
export async function dueChoices(db: Db, lesson: Lesson): Promise<DueChoice[]> {
  return db
    .select({ id: cards.id, type: annotations.type, text: lines.text })
    .from(cards)
    .innerJoin(annotations, eq(annotations.id, cards.annotationId))
    .innerJoin(lines, eq(lines.id, annotations.lineId))
    .innerJoin(lessons, eq(lessons.id, cards.lessonId))
    .where(
      and(
        eq(cards.studentId, lesson.studentId),
        eq(lessons.tutorId, lesson.tutorId),
        lte(cards.dueAt, Date.now()),
        notInArray(
          cards.id,
          db
            .select({ id: agendaItems.cardId })
            .from(agendaItems)
            .where(and(eq(agendaItems.lessonId, lesson.id), isNotNull(agendaItems.cardId))),
        ),
      ),
    )
    .orderBy(asc(cards.dueAt), asc(lines.startMs))
    .limit(MAX_DUE_CHOICES);
}

/** The card a turn drills. The student sees its back only once the turn ends. */
export async function drillCard(
  db: Db,
  cardId: string,
  turn: { startedAt: number; endedAt: number | null },
  viewerIsTutor: boolean,
): Promise<DrillCard | null> {
  const row = await db
    .select({ card: cards, annotation: annotations, said: lines.text })
    .from(cards)
    .innerJoin(annotations, eq(annotations.id, cards.annotationId))
    .innerJoin(lines, eq(lines.id, annotations.lineId))
    .where(eq(cards.id, cardId))
    .get();
  if (!row) return null;
  const { card, annotation, said } = row;
  return {
    id: card.id,
    type: annotation.type,
    said,
    charStart: annotation.charStart,
    charEnd: annotation.charEnd,
    answer:
      viewerIsTutor || turn.endedAt !== null
        ? { note: annotation.note, correction: annotation.correction, syllables: annotation.syllables }
        : null,
    graded: card.lastReviewedAt !== null && card.lastReviewedAt >= turn.startedAt,
  };
}

/** Records an SM-2 grade. The grade is the only input to the new schedule. */
export async function gradeCard(db: Db, user: User, cardId: string, grade: Grade): Promise<ScheduledState> {
  const { card } = await ownCard(db, user, cardId);
  const now = Date.now();
  const next = applyReview(card, grade, now);
  await db
    .update(cards)
    .set({ ...next, lastReviewedAt: now, lastGrade: grade })
    .where(eq(cards.id, card.id));
  return next;
}

/** Resets a card's SM-2 state so it returns to today's queue as new. */
export async function resetCard(db: Db, user: User, cardId: string): Promise<ScheduledState> {
  const { card } = await ownCard(db, user, cardId);
  const next = newCardState(Date.now());
  await db
    .update(cards)
    .set({ ...next, lastReviewedAt: null, lastGrade: null })
    .where(eq(cards.id, card.id));
  return next;
}
