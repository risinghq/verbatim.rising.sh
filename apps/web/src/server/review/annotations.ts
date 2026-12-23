import { asc, eq, inArray } from "drizzle-orm";
import {
  formatSyllables,
  MAX_CORRECTION_LENGTH,
  MAX_MODEL_TAKE_MS,
  MAX_SYLLABLES_LENGTH,
  parseSyllables,
  type AnnotationSource,
  type AnnotationType,
  type AnnotationView,
  type ModelTake,
} from "../../shared/notes";
import { newCardState } from "../../shared/scheduling";
import { liveLesson, ownLesson, type Lesson } from "../people/access";
import { batch, type Db } from "../db/client";
import { annotations, cards, retries, users } from "../db/schema";
import { forbidden, notFound, Refused } from "../errors";
import { lessonLine, type Line } from "../transcript/lines";
import { putAudio, serveObject } from "../storage";
import type { User } from "../people/users";

const MAX_NOTE_LENGTH = 2000;

/** The text is optional: the type, the marked words and a correction already say what to practise. */
export function normalizeNote(note: string): string {
  const trimmed = note.trim();
  if (trimmed.length > MAX_NOTE_LENGTH) {
    throw new Refused(`A note cannot be longer than ${MAX_NOTE_LENGTH} characters`);
  }
  return trimmed;
}

/** A blank correction means the note proposes no wording. */
export function normalizeCorrection(correction: string | null | undefined): string | null {
  const trimmed = correction?.trim() ?? "";
  if (trimmed === "") return null;
  if (trimmed.length > MAX_CORRECTION_LENGTH) {
    throw new Refused(`A correction cannot be longer than ${MAX_CORRECTION_LENGTH} characters`);
  }
  return trimmed;
}

/** Blank means no syllables. Only a pronunciation note stresses a syllable, so other types refuse them. */
export function normalizeSyllables(value: string | null | undefined, type: AnnotationType): string | null {
  const syllables = parseSyllables(value ?? "");
  if (syllables.parts.length === 0) return null;
  if (type !== "pronunciation") throw new Refused("Only a pronunciation note can mark syllables");
  if (syllables.parts.length < 2) throw new Refused("Split the words into at least two syllables");
  const stored = formatSyllables(syllables);
  if (stored.length > MAX_SYLLABLES_LENGTH) {
    throw new Refused(`Syllables cannot be longer than ${MAX_SYLLABLES_LENGTH} characters`);
  }
  return stored;
}

export type Range = { charStart: number | null; charEnd: number | null };

/** Checks an optional word range. A range over the whole line is stored as no range. */
export function normalizeRange(text: string, charStart?: number | null, charEnd?: number | null): Range {
  const none = { charStart: null, charEnd: null };
  if (charStart == null && charEnd == null) return none;
  if (charStart == null || charEnd == null)
    throw new Refused("A word range needs both charStart and charEnd");
  if (!Number.isInteger(charStart) || !Number.isInteger(charEnd)) {
    throw new Refused("A word range must use integer character offsets");
  }
  if (charStart < 0 || charEnd > text.length || charStart >= charEnd) {
    throw new Refused("That word range is outside the transcript line");
  }
  if (charStart === 0 && charEnd === text.length) return none;
  return { charStart, charEnd };
}

export const lessonAnnotations = (db: Db, lessonId: string) =>
  db
    .select({ annotation: annotations, authorName: users.name })
    .from(annotations)
    .leftJoin(users, eq(users.id, annotations.authorId))
    .where(eq(annotations.lessonId, lessonId))
    .orderBy(asc(annotations.createdAt));

type AnnotationRow = Awaited<ReturnType<typeof lessonAnnotations>>[number];

export const annotationView = (
  { annotation, authorName }: AnnotationRow,
  editable: boolean,
  userId: string,
): AnnotationView => ({
  id: annotation.id,
  lineId: annotation.lineId,
  type: annotation.type,
  note: annotation.note,
  correction: annotation.correction,
  syllables: annotation.syllables,
  charStart: annotation.charStart,
  charEnd: annotation.charEnd,
  authorId: annotation.authorId,
  authorName,
  isOwn: editable && annotation.authorId === userId,
  source: annotation.source,
  createdAt: annotation.createdAt,
  model: modelTake(annotation),
});

type NewAnnotation = {
  lesson: Lesson;
  line: Line;
  type: AnnotationType;
  note: string;
  correction?: string | null;
  syllables?: string | null;
  range: Range;
  authorId: string;
  source: AnnotationSource;
};

/**
 * The statements that write a note and its review card together, so a note
 * never exists without its place in the student's queue.
 */
export function insertAnnotation(db: Db, input: NewAnnotation, now: number) {
  const id = crypto.randomUUID();
  return {
    id,
    statements: [
      db.insert(annotations).values({
        id,
        lessonId: input.lesson.id,
        lineId: input.line.id,
        type: input.type,
        note: input.note,
        correction: input.correction ?? null,
        syllables: input.syllables ?? null,
        ...input.range,
        authorId: input.authorId,
        source: input.source,
        createdAt: now,
      }),
      db.insert(cards).values({
        id: crypto.randomUUID(),
        lessonId: input.lesson.id,
        annotationId: id,
        studentId: input.lesson.studentId,
        ...newCardState(now),
      }),
    ],
  };
}

export type AnnotationInput = {
  lineId: string;
  type: AnnotationType;
  note: string;
  correction?: string | null;
  syllables?: string | null;
  charStart?: number | null;
  charEnd?: number | null;
};

export async function createAnnotation(
  db: Db,
  user: User,
  lessonId: string,
  input: AnnotationInput,
): Promise<{ id: string }> {
  const lesson = await liveLesson(db, user, lessonId);
  const line = await lessonLine(db, lesson, input.lineId);
  const { id, statements } = insertAnnotation(
    db,
    {
      lesson,
      line,
      type: input.type,
      note: normalizeNote(input.note),
      correction: normalizeCorrection(input.correction),
      syllables: normalizeSyllables(input.syllables, input.type),
      range: normalizeRange(line.text, input.charStart, input.charEnd),
      authorId: user.id,
      source: "tutor",
    },
    Date.now(),
  );
  await batch(db, statements);
  return { id };
}

/** Both participants read notes; only the author changes or removes one. */
async function authoredAnnotation(db: Db, user: User, annotationId: string) {
  const annotation = await db.select().from(annotations).where(eq(annotations.id, annotationId)).get();
  if (!annotation) throw notFound("Annotation not found");
  await liveLesson(db, user, annotation.lessonId);
  if (annotation.authorId !== user.id) throw forbidden("That note was written by someone else");
  return annotation;
}

/**
 * Changes a note's type, text, correction or syllables. Its anchor never moves.
 * A note that stops being about pronunciation drops its syllables.
 */
export async function updateAnnotation(
  db: Db,
  user: User,
  annotationId: string,
  patch: { type?: AnnotationType; note?: string; correction?: string | null; syllables?: string | null },
): Promise<void> {
  const annotation = await authoredAnnotation(db, user, annotationId);
  const type = patch.type ?? annotation.type;
  const syllables =
    patch.syllables !== undefined
      ? normalizeSyllables(patch.syllables, type)
      : type !== "pronunciation" && annotation.syllables !== null
        ? null
        : undefined;
  const changes = {
    ...(patch.type === undefined ? {} : { type: patch.type }),
    ...(patch.note === undefined ? {} : { note: normalizeNote(patch.note) }),
    ...(patch.correction === undefined ? {} : { correction: normalizeCorrection(patch.correction) }),
    ...(syllables === undefined ? {} : { syllables }),
  };
  if (Object.keys(changes).length === 0) return;
  await db.update(annotations).set(changes).where(eq(annotations.id, annotation.id));
}

export const MAX_MODEL_BYTES = 3_000_000;

type Annotation = typeof annotations.$inferSelect;

/** The key's id changes with each take, so a cached old take is never played. */
export function modelTake(annotation: Annotation): ModelTake | null {
  if (annotation.modelAudioKey === null || annotation.modelDurationMs === null) return null;
  const take = annotation.modelAudioKey.split("/").pop();
  return {
    url: `/api/annotations/${annotation.id}/model?take=${take}`,
    durationMs: annotation.modelDurationMs,
  };
}

export async function checkModelTake(
  db: Db,
  user: User,
  annotationId: string,
  durationMs: number,
): Promise<Annotation> {
  const annotation = await authoredAnnotation(db, user, annotationId);
  if (durationMs > MAX_MODEL_TAKE_MS) {
    throw new Refused(`A model recording cannot be longer than ${MAX_MODEL_TAKE_MS / 1000} seconds`);
  }
  return annotation;
}

/** Stores the author's take and replaces the one before it. */
export async function saveModelTake(
  db: Db,
  bucket: R2Bucket,
  annotation: Annotation,
  upload: { request: Request; size: number; durationMs: number },
): Promise<ModelTake> {
  const key = `models/${crypto.randomUUID()}`;
  await putAudio(bucket, key, upload.request, upload.size);
  const fields = { modelAudioKey: key, modelDurationMs: Math.round(upload.durationMs) };
  await db.update(annotations).set(fields).where(eq(annotations.id, annotation.id));
  if (annotation.modelAudioKey !== null) await bucket.delete(annotation.modelAudioKey);
  return modelTake({ ...annotation, ...fields })!;
}

export async function removeModelTake(
  db: Db,
  bucket: R2Bucket,
  user: User,
  annotationId: string,
): Promise<void> {
  const annotation = await authoredAnnotation(db, user, annotationId);
  if (annotation.modelAudioKey === null) return;
  await db
    .update(annotations)
    .set({ modelAudioKey: null, modelDurationMs: null })
    .where(eq(annotations.id, annotation.id));
  await bucket.delete(annotation.modelAudioKey);
}

/** Both people of the pair hear the model take. */
export async function serveModelTake(
  db: Db,
  bucket: R2Bucket,
  user: User,
  annotationId: string,
  request: Request,
): Promise<Response> {
  const annotation = await db.select().from(annotations).where(eq(annotations.id, annotationId)).get();
  if (!annotation) throw notFound("Annotation not found");
  await ownLesson(db, user, annotation.lessonId);
  if (annotation.modelAudioKey === null) throw notFound("That note has no model recording");
  return serveObject(bucket, annotation.modelAudioKey, request, "private, max-age=86400, immutable");
}

/** Removes a note. Its card, retries and scores cascade; their audio and the model take are deleted from R2. */
export async function removeAnnotation(
  db: Db,
  bucket: R2Bucket,
  user: User,
  annotationId: string,
): Promise<void> {
  const annotation = await authoredAnnotation(db, user, annotationId);
  const keys = (
    await db
      .select({ key: retries.audioKey })
      .from(retries)
      .where(
        inArray(
          retries.cardId,
          db.select({ id: cards.id }).from(cards).where(eq(cards.annotationId, annotation.id)),
        ),
      )
  ).map((row) => row.key);
  if (annotation.modelAudioKey !== null) keys.push(annotation.modelAudioKey);
  await db.delete(annotations).where(eq(annotations.id, annotation.id));
  if (keys.length > 0) await bucket.delete(keys);
}
