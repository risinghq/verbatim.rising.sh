import { and, asc, eq, gt, inArray, lte, sql, type SQL, type SQLWrapper } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import {
  cardStage,
  MIN_EASE,
  newCardState,
  type AnkiScheduleUpdate,
  type AudioRef,
  type CardDeck,
  type DeckCard,
  type DueCard,
  type ReviewQueue,
  type RetryView,
} from "@verbatim/contract";
import { ownCard, ownLesson } from "./access";
import { modelTake } from "./annotations";
import { batch, type Db } from "./db/client";
import { annotations, cards, lessons, lines, retries, retryScores, users } from "./db/schema";
import { applyReview, DAY_MS, type Grade, type ScheduledState } from "./scheduling";
import type { User } from "./users";

/** How far ahead the queue counts cards coming due. */
const UPCOMING_WINDOW_DAYS = 7;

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

/** The retries on the given cards, oldest first, each with its score. */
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

/** Card ids as a subquery or a list. A subquery keeps D1 under its bound-parameter cap. */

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

/** Pulls review scheduling progress from Anki back into Verbatim cards. */
export async function syncAnkiSchedules(
  db: Db,
  user: User,
  updates: AnkiScheduleUpdate[],
): Promise<{ updated: number }> {
  if (updates.length === 0) return { updated: 0 };
  const now = Date.now();
  const statements = [];
  for (const item of updates) {
    const { card } = await ownCard(db, user, item.cardId);
    const interval = Math.max(0, Math.round(item.interval));
    const ease = Math.max(MIN_EASE, Math.min(5, item.ease));
    const repetitions = Math.max(0, Math.round(item.repetitions));
    const lapses = Math.max(0, Math.round(item.lapses));
    statements.push(
      db
        .update(cards)
        .set({
          interval,
          ease,
          repetitions,
          lapses,
          dueAt: Math.round(item.dueAt),
          lastReviewedAt: repetitions > 0 || lapses > 0 ? (card.lastReviewedAt ?? now) : null,
        })
        .where(eq(cards.id, card.id)),
    );
  }
  await batch(db, statements);
  return { updated: statements.length };
}
