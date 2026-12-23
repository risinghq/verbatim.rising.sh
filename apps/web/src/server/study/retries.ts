import { asc, eq, inArray, type SQLWrapper } from "drizzle-orm";
import { RETRY_TYPES, takesRetry } from "../../shared/notes";
import { MAX_SCORED_TEXT_LENGTH, type RetryView } from "../../shared/takes";
import { ownCard, type Card } from "../people/access";
import type { Db } from "../db/client";
import { annotations, cards, lines, retries, retryScores } from "../db/schema";
import { forbidden, notFound, Refused } from "../errors";
import { readPronunciation } from "./pronounce";
import { enqueue } from "../queue";
import { audioTypeOf, putAudio, serveObject } from "../storage";
import type { User } from "../people/users";

const MAX_RETRY_MS = 120_000;
/** Keeps a card's history short enough to compare at a glance. */
const MAX_RETRIES_PER_CARD = 20;

async function retryableNote(db: Db, card: Card) {
  const annotation = await db.select().from(annotations).where(eq(annotations.id, card.annotationId)).get();
  if (!annotation) throw notFound("That card's note no longer exists");
  if (!takesRetry(annotation)) {
    throw new Refused(
      `A retry recording only applies to ${RETRY_TYPES.join(" and ")} notes or notes with a correction, not ${annotation.type}`,
    );
  }
  return annotation;
}

export async function checkRetry(db: Db, user: User, cardId: string, durationMs: number): Promise<Card> {
  const { card } = await ownCard(db, user, cardId);
  await retryableNote(db, card);
  if (durationMs > MAX_RETRY_MS) {
    throw new Refused(`A retry recording cannot be longer than ${MAX_RETRY_MS / 1000} seconds`);
  }
  if ((await db.$count(retries, eq(retries.cardId, card.id))) >= MAX_RETRIES_PER_CARD) {
    throw new Refused(
      `This card already has ${MAX_RETRIES_PER_CARD} retries. Delete one before recording another.`,
    );
  }
  return card;
}

/** Stores a checked take and queues its scoring. */
export async function saveRetry(
  env: Env,
  db: Db,
  user: User,
  card: Card,
  upload: { request: Request; size: number; durationMs: number },
): Promise<{ id: string }> {
  const id = crypto.randomUUID();
  const key = `retries/${id}`;
  await putAudio(env.AUDIO, key, upload.request, upload.size);
  await db.insert(retries).values({
    id,
    cardId: card.id,
    audioKey: key,
    audioType: audioTypeOf(upload.request),
    recordedBy: user.id,
    durationMs: Math.round(upload.durationMs),
    createdAt: Date.now(),
  });
  if (env.OPENPRONOUNCE_URL) await enqueue(env, { kind: "score-retry", retryId: id });
  return { id };
}

async function findRetry(db: Db, retryId: string) {
  const retry = await db.select().from(retries).where(eq(retries.id, retryId)).get();
  if (!retry) throw notFound("Retry recording not found");
  return retry;
}

export async function removeRetry(db: Db, bucket: R2Bucket, user: User, retryId: string): Promise<void> {
  const retry = await findRetry(db, retryId);
  await ownCard(db, user, retry.cardId);
  if (retry.recordedBy !== user.id) throw forbidden("That retry was recorded by someone else");
  await db.delete(retries).where(eq(retries.id, retry.id));
  await bucket.delete(retry.audioKey);
}

export async function serveRetry(db: Db, bucket: R2Bucket, user: User, retryId: string, request: Request) {
  const retry = await findRetry(db, retryId);
  await ownCard(db, user, retry.cardId);
  return serveObject(bucket, retry.audioKey, request, "private, max-age=3600");
}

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
      url: `/api/retries/${retry.id}/audio`,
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

/** The phrase a take should contain: the marked words, else the whole line. */
export function expectedTextFor(
  lineText: string,
  charStart: number | null,
  charEnd: number | null,
): string | null {
  const raw = charStart === null || charEnd === null ? lineText : lineText.slice(charStart, charEnd);
  const text = raw.trim();
  if (text === "" || text.length > MAX_SCORED_TEXT_LENGTH) return null;
  return text;
}

/** Scores one take against the words its note marks, or against the correction. */
export async function scoreRetry(env: Env, db: Db, retryId: string, lastAttempt: boolean): Promise<void> {
  const base = env.OPENPRONOUNCE_URL;
  if (!base) return;
  const target = await db
    .select({ retry: retries, line: lines, annotation: annotations, existing: retryScores.status })
    .from(retries)
    .innerJoin(cards, eq(cards.id, retries.cardId))
    .innerJoin(annotations, eq(annotations.id, cards.annotationId))
    .innerJoin(lines, eq(lines.id, annotations.lineId))
    .leftJoin(retryScores, eq(retryScores.retryId, retries.id))
    .where(eq(retries.id, retryId))
    .get();
  if (!target || (target.existing !== null && target.existing !== "scoring")) return;
  const expectedText =
    target.annotation.correction ??
    expectedTextFor(target.line.text, target.annotation.charStart, target.annotation.charEnd);
  if (expectedText === null) return;
  if (target.existing === null) {
    await db
      .insert(retryScores)
      .values({ retryId, expectedText, status: "scoring", createdAt: Date.now() })
      .onConflictDoNothing();
  }

  const result = await readPronunciation(env, base, target.retry.audioKey, expectedText, lastAttempt);
  await db
    .update(retryScores)
    .set({ ...result, completedAt: Date.now() })
    .where(eq(retryScores.retryId, retryId));
}
