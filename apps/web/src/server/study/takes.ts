import { asc, eq, inArray, type SQL, type SQLWrapper } from "drizzle-orm";
import { readingParts } from "../../shared/agenda";
import { RETRY_TYPES, takesRetry } from "../../shared/notes";
import { MAX_PRACTICE_MS, MAX_SCORED_TEXT_LENGTH, type TakeView } from "../../shared/takes";
import type { Db } from "../db/client";
import { agendaItems, annotations, lines, takes } from "../db/schema";
import { forbidden, notFound, Refused } from "../errors";
import { ownCard, ownLesson } from "../people/access";
import type { User } from "../people/users";
import { enqueue } from "../queue";
import { audioTypeOf, putAudio, serveObject } from "../storage";
import { readPronunciation } from "./pronounce";

const MAX_CARD_TAKE_MS = 120_000;
/** Keeps a card's history short enough to compare at a glance. */
const MAX_TAKES_PER_CARD = 20;
/** Enough for several tries at every part of a long reading. */
const MAX_TAKES_PER_ITEM = 50;

/** What a take is recorded against, and the words it should say. Null words are free speech. */
type TakeTarget = ({ cardId: string } | { agendaItemId: string }) & { expectedText: string | null };

async function requireRoom(db: Db, on: SQL, limit: number, place: string): Promise<void> {
  if ((await db.$count(takes, on)) >= limit) {
    throw new Refused(`This ${place} already has ${limit} takes. Delete one before recording another.`);
  }
}

/** A take on a card says the correction, else the words the note marks, else the whole line. */
export async function checkCardTake(
  db: Db,
  user: User,
  cardId: string,
  durationMs: number,
): Promise<TakeTarget> {
  const { card } = await ownCard(db, user, cardId);
  const noted = await db
    .select({ note: annotations, text: lines.text })
    .from(annotations)
    .innerJoin(lines, eq(lines.id, annotations.lineId))
    .where(eq(annotations.id, card.annotationId))
    .get();
  if (!noted) throw notFound("That card's note no longer exists");
  const { note, text } = noted;
  if (!takesRetry(note)) {
    throw new Refused(
      `A take only applies to ${RETRY_TYPES.join(" and ")} notes or notes with a correction, not ${note.type}`,
    );
  }
  if (durationMs > MAX_CARD_TAKE_MS) {
    throw new Refused(`A take on a card cannot be longer than ${MAX_CARD_TAKE_MS / 1000} seconds`);
  }
  await requireRoom(db, eq(takes.cardId, card.id), MAX_TAKES_PER_CARD, "card");
  const marked =
    note.charStart === null || note.charEnd === null ? text : text.slice(note.charStart, note.charEnd);
  return { cardId: card.id, expectedText: note.correction ?? (marked.trim() || null) };
}

/** A take on a reading says one of its parts; a take on a topic is free speech. */
export async function checkAgendaTake(
  db: Db,
  user: User,
  itemId: string,
  durationMs: number,
  part: number | undefined,
): Promise<TakeTarget> {
  const item = await db.select().from(agendaItems).where(eq(agendaItems.id, itemId)).get();
  if (!item) throw notFound("Agenda item not found");
  await ownLesson(db, user, item.lessonId);
  if (durationMs > MAX_PRACTICE_MS) {
    throw new Refused(`A practice take cannot be longer than ${MAX_PRACTICE_MS / 60_000} minutes`);
  }
  let expectedText: string | null = null;
  if (item.kind === "reading") {
    const parts = readingParts(item.body ?? "");
    if (part === undefined || !Number.isInteger(part) || part < 0 || part >= parts.length) {
      throw new Refused(`A take on a reading names one of its ${parts.length} parts`);
    }
    expectedText = parts[part]!;
  } else if (part !== undefined) {
    throw new Refused("A topic has no parts");
  }
  await requireRoom(db, eq(takes.agendaItemId, item.id), MAX_TAKES_PER_ITEM, "item");
  return { agendaItemId: item.id, expectedText };
}

/** Stores a checked take and queues its scoring when its words are short enough to score. */
export async function saveTake(
  env: Env,
  db: Db,
  user: User,
  target: TakeTarget,
  upload: { request: Request; size: number; durationMs: number },
): Promise<{ id: string }> {
  const id = crypto.randomUUID();
  const audioKey = `takes/${id}`;
  const scored =
    Boolean(env.PRONUNCIATION_URL) &&
    target.expectedText !== null &&
    target.expectedText.length <= MAX_SCORED_TEXT_LENGTH;
  await putAudio(env.AUDIO, audioKey, upload.request, upload.size);
  await db.insert(takes).values({
    ...target,
    id,
    audioKey,
    audioType: audioTypeOf(upload.request),
    recordedBy: user.id,
    durationMs: Math.round(upload.durationMs),
    createdAt: Date.now(),
    scoreStatus: scored ? "scoring" : null,
  });
  if (scored) await enqueue(env, { kind: "score-take", takeId: id });
  return { id };
}

/** A take is as private as the lesson its card or agenda item belongs to. */
async function memberTake(db: Db, user: User, takeId: string) {
  const take = await db
    .select({
      id: takes.id,
      cardId: takes.cardId,
      recordedBy: takes.recordedBy,
      audioKey: takes.audioKey,
      itemLessonId: agendaItems.lessonId,
    })
    .from(takes)
    .leftJoin(agendaItems, eq(agendaItems.id, takes.agendaItemId))
    .where(eq(takes.id, takeId))
    .get();
  if (!take) throw notFound("That take was not found");
  if (take.cardId !== null) await ownCard(db, user, take.cardId);
  else await ownLesson(db, user, take.itemLessonId!);
  return take;
}

export async function serveTake(db: Db, bucket: R2Bucket, user: User, takeId: string, request: Request) {
  const take = await memberTake(db, user, takeId);
  return serveObject(bucket, take.audioKey, request, "private, max-age=86400, immutable");
}

/** Both people hear a take, and only its speaker deletes it. */
export async function removeTake(db: Db, bucket: R2Bucket, user: User, takeId: string): Promise<void> {
  const take = await memberTake(db, user, takeId);
  if (take.recordedBy !== user.id) throw forbidden("That take was recorded by someone else");
  await db.delete(takes).where(eq(takes.id, take.id));
  await bucket.delete(take.audioKey);
}

/** The audio keys of the takes a deletion is about to cascade to. */
export async function takeAudioKeys(db: Db, where: SQL | undefined): Promise<string[]> {
  const rows = await db.select({ key: takes.audioKey }).from(takes).where(where);
  return rows.map((row) => row.key);
}

/**
 * The takes on the given cards or agenda items, oldest first, by the id of what they are on.
 * Pass a subquery where the ids can be many, so D1 stays under its bound-parameter cap.
 */
export async function takesOn(
  db: Db,
  target: "cardId" | "agendaItemId",
  ids: SQLWrapper | string[],
): Promise<Map<string, TakeView[]>> {
  const byTarget = new Map<string, TakeView[]>();
  const rows = await db
    .select({
      on: takes[target],
      id: takes.id,
      expectedText: takes.expectedText,
      durationMs: takes.durationMs,
      recordedBy: takes.recordedBy,
      createdAt: takes.createdAt,
      status: takes.scoreStatus,
      score: takes.score,
      misses: takes.misses,
      error: takes.error,
    })
    .from(takes)
    .where(inArray(takes[target], ids))
    .orderBy(asc(takes.createdAt));
  for (const { on, status, score, misses, error, ...take } of rows) {
    const view: TakeView = {
      ...take,
      url: `/api/takes/${take.id}/audio`,
      score: status && { status, score, misses: misses ?? [], error },
    };
    byTarget.set(on!, [...(byTarget.get(on!) ?? []), view]);
  }
  return byTarget;
}

/** Scores one take against the words it should say. */
export async function scoreTake(env: Env, db: Db, takeId: string, lastAttempt: boolean): Promise<void> {
  const base = env.PRONUNCIATION_URL;
  if (!base) return;
  const take = await db
    .select({ status: takes.scoreStatus, audioKey: takes.audioKey, expectedText: takes.expectedText })
    .from(takes)
    .where(eq(takes.id, takeId))
    .get();
  if (!take || take.status !== "scoring" || take.expectedText === null) return;
  const { status, ...fields } = await readPronunciation(
    env,
    base,
    take.audioKey,
    take.expectedText,
    lastAttempt,
  );
  await db
    .update(takes)
    .set({ ...fields, scoreStatus: status, scoredAt: Date.now() })
    .where(eq(takes.id, takeId));
}
