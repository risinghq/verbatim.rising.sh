import { and, asc, desc, eq, inArray, isNotNull, or } from "drizzle-orm";
import { MAX_TITLE_LENGTH, type AudioRef, type LessonSummary } from "../../shared/lesson";
import { liveLesson, ownLesson, type Lesson } from "../people/access";
import { agendaOrder } from "./agenda";
import type { Db } from "../db/client";
import { agendaItems, annotations, lessons, takes, users } from "../db/schema";
import { conflict, notFound, Refused } from "../errors";
import { takeAudioKeys } from "../study/takes";
import { serveObject } from "../storage";
import { findUser, type User } from "../people/users";

export async function pairOf(db: Db, user: User): Promise<{ tutor: User; student: User }> {
  if (!user.partnerId) throw new Refused("Not paired with a tutor/student yet");
  const partner = await findUser(db, user.partnerId);
  if (!partner) throw new Refused("Paired user no longer exists");
  if (!user.role || !partner.role) throw new Refused("Both users must have a role set");
  if (user.role === partner.role) throw new Refused("A lesson session needs one tutor and one student");
  return user.role === "tutor" ? { tutor: user, student: partner } : { tutor: partner, student: user };
}

/** A lesson of this pair whose call is still open, in the room, Google Meet or Zoom. */
const isOpenCall = (tutorId: string, studentId: string) =>
  and(
    eq(lessons.tutorId, tutorId),
    eq(lessons.studentId, studentId),
    eq(lessons.status, "recording"),
    or(isNotNull(lessons.meetingId), isNotNull(lessons.meetUrl)),
  );

/** The pair's lesson whose call is still open, if any. */
export async function openCall(db: Db, user: User) {
  const { tutor, student } = await pairOf(db, user);
  return db.select().from(lessons).where(isOpenCall(tutor.id, student.id)).get();
}

/** Whether the person's pair has a call open. Someone without a partner or a role has none. */
export async function hasOpenCall(db: Db, user: User): Promise<boolean> {
  if (!user.partnerId || !user.role) return false;
  const open =
    user.role === "tutor" ? isOpenCall(user.id, user.partnerId) : isOpenCall(user.partnerId, user.id);
  return (await db.$count(lessons, open)) > 0;
}

/**
 * Starts a recording. The pair's oldest planned lesson becomes the recording,
 * so its agenda carries over.
 */
export async function startLesson(db: Db, user: User): Promise<{ id: string }> {
  const { tutor, student } = await pairOf(db, user);
  const started = { startedAt: Date.now(), status: "recording" } as const;
  const planned = await db
    .select({ id: lessons.id })
    .from(lessons)
    .where(
      and(eq(lessons.tutorId, tutor.id), eq(lessons.studentId, student.id), eq(lessons.status, "planned")),
    )
    .orderBy(asc(lessons.startedAt))
    .limit(1)
    .get();
  if (planned) {
    // Conditional, so two calls racing for one plan cannot both take it.
    const taken = await db
      .update(lessons)
      .set(started)
      .where(and(eq(lessons.id, planned.id), eq(lessons.status, "planned")))
      .returning({ id: lessons.id });
    if (taken.length === 1) return { id: planned.id };
  }
  const id = crypto.randomUUID();
  await db.insert(lessons).values({ id, tutorId: tutor.id, studentId: student.id, ...started });
  return { id };
}

/** A lesson the pair prepares before the call. */
export async function planLesson(db: Db, user: User, title: string | null): Promise<{ id: string }> {
  const { tutor, student } = await pairOf(db, user);
  const id = crypto.randomUUID();
  await db.insert(lessons).values({
    id,
    tutorId: tutor.id,
    studentId: student.id,
    title: normalizeTitle(title),
    startedAt: Date.now(),
    status: "planned",
  });
  return { id };
}

function normalizeTitle(title: string | null | undefined): string | null {
  const trimmed = title?.trim() ?? "";
  if (trimmed === "") return null;
  if (trimmed.length > MAX_TITLE_LENGTH) {
    throw new Refused(`A lesson title cannot be longer than ${MAX_TITLE_LENGTH} characters`);
  }
  return trimmed;
}

/** Either person names a lesson; a blank title clears it. */
export async function renameLesson(
  db: Db,
  user: User,
  lessonId: string,
  title: string | null,
): Promise<void> {
  const lesson = await liveLesson(db, user, lessonId);
  await db
    .update(lessons)
    .set({ title: normalizeTitle(title) })
    .where(eq(lessons.id, lesson.id));
}

/**
 * Drops a plan that will not happen, with the practice takes on its agenda.
 * A recorded lesson is never deleted here.
 */
export async function removePlannedLesson(
  db: Db,
  bucket: R2Bucket,
  user: User,
  lessonId: string,
): Promise<void> {
  const lesson = await liveLesson(db, user, lessonId);
  if (lesson.status !== "planned") throw conflict("Only a planned lesson can be deleted");
  const items = db
    .select({ id: agendaItems.id })
    .from(agendaItems)
    .where(eq(agendaItems.lessonId, lesson.id));
  const keys = await takeAudioKeys(db, inArray(takes.agendaItemId, items));
  await db.delete(lessons).where(and(eq(lessons.id, lesson.id), eq(lessons.status, "planned")));
  if (keys.length > 0) await bucket.delete(keys);
}

/** The user's lessons, newest first. */
export async function listLessons(db: Db, user: User): Promise<LessonSummary[]> {
  const rows = await db
    .select({
      lesson: lessons,
      annotationCount: db.$count(annotations, eq(annotations.lessonId, lessons.id)),
    })
    .from(lessons)
    .where(or(eq(lessons.tutorId, user.id), eq(lessons.studentId, user.id)))
    .orderBy(desc(lessons.startedAt));
  const partnerIds = [
    ...new Set(rows.map(({ lesson }) => (lesson.tutorId === user.id ? lesson.studentId : lesson.tutorId))),
  ];
  const names = new Map(
    partnerIds.length === 0
      ? []
      : (
          await db.select({ id: users.id, name: users.name }).from(users).where(inArray(users.id, partnerIds))
        ).map((row) => [row.id, row.name]),
  );
  const agendas = new Map<string, string[]>();
  if (rows.length > 0) {
    const items = await db
      .select({ lessonId: agendaItems.lessonId, text: agendaItems.text })
      .from(agendaItems)
      .innerJoin(lessons, eq(lessons.id, agendaItems.lessonId))
      .where(or(eq(lessons.tutorId, user.id), eq(lessons.studentId, user.id)))
      .orderBy(agendaOrder);
    for (const item of items) agendas.set(item.lessonId, [...(agendas.get(item.lessonId) ?? []), item.text]);
  }
  return rows.map(({ lesson, annotationCount }) => {
    const isTutor = lesson.tutorId === user.id;
    return {
      id: lesson.id,
      title: lesson.title,
      agenda: agendas.get(lesson.id) ?? [],
      startedAt: lesson.startedAt,
      endedAt: lesson.endedAt,
      status: lesson.status,
      audioDurationMs: lesson.audioDurationMs,
      annotationCount,
      partnerName: names.get(isTutor ? lesson.studentId : lesson.tutorId) ?? null,
      viewerRole: isTutor ? "tutor" : "student",
    };
  });
}

/** Where the lesson's recording plays from, or null without one. */
export function lessonAudio(lesson: Lesson): AudioRef | null {
  if (lesson.audioKey === null) return null;
  return {
    url: `/api/lessons/${lesson.id}/audio`,
    durationMs: lesson.audioDurationMs,
    offsetMs: lesson.audioOffsetMs ?? 0,
  };
}

/** The lesson recording for either person, revalidated against its ETag. */
export async function serveLessonAudio(
  db: Db,
  bucket: R2Bucket,
  user: User,
  lessonId: string,
  request: Request,
) {
  const lesson = await ownLesson(db, user, lessonId);
  if (!lesson.audioKey) throw notFound("This lesson has no recording");
  return serveObject(bucket, lesson.audioKey, request, "private, no-cache");
}
