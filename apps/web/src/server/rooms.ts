import { and, eq, isNull } from "drizzle-orm";
import type { LessonStatus } from "@verbatim/contract";
import { liveLesson, requireTutor } from "./access";
import { endLinkedLesson } from "./calls";
import type { Db } from "./db/client";
import { lessons } from "./db/schema";
import { conflict } from "./errors";
import { openCall, pairOf, startLesson } from "./lessons";
import { enqueue } from "./queue";
import * as rtk from "./realtime";
import { closeOpenTurn } from "./turns";
import { agreeToRecording, type User } from "./users";

/**
 * Puts the user in the pair's room. The first of the two to enter starts the
 * lesson and its meeting; the second joins the same one. A first entry must
 * come from the room notice, since entering is the person's agreement to
 * being recorded.
 */
export async function enterRoom(
  env: Env,
  db: Db,
  user: User,
  acceptsNotice: boolean,
): Promise<{ lessonId: string; authToken: string }> {
  const { tutor } = await pairOf(db, user);
  await agreeToRecording(db, user, acceptsNotice);
  let lesson = await openCall(db, user);
  if (lesson?.meetUrl) throw conflict("This lesson is open in another call. End it first.");
  if (!lesson) {
    const { id } = await startLesson(db, user);
    const meetingId = await rtk.createMeeting(env, `Lesson ${id}`);
    // Conditional, so a lesson keeps the first meeting set on it.
    await db
      .update(lessons)
      .set({ meetingId })
      .where(and(eq(lessons.id, id), isNull(lessons.meetingId)));
    lesson = await db.select().from(lessons).where(eq(lessons.id, id)).get();
  }
  if (!lesson?.meetingId) throw conflict("The lesson room could not be opened");
  const authToken = await rtk.addParticipant(env, lesson.meetingId, {
    userId: user.id,
    name: user.name,
    preset: user.id === tutor.id ? "group_call_host" : "group_call_participant",
  });
  return { lessonId: lesson.id, authToken };
}

/**
 * Starts the room's two recordings once someone is in the room, since
 * RealtimeKit only records a live meeting: one file per person for the
 * transcript, and one mixed file for playback. Each later call finds them
 * started.
 */
export async function startRoomRecording(env: Env, db: Db, user: User, lessonId: string): Promise<void> {
  const lesson = await liveLesson(db, user, lessonId);
  const meetingId = lesson.meetingId;
  if (lesson.status !== "recording" || !meetingId) return;
  if (!lesson.recordingId) {
    await keepFirst(env, db, lesson.id, "recordingId", await rtk.startTrackRecording(env, meetingId));
  }
  if (!lesson.mixRecordingId) {
    await keepFirst(env, db, lesson.id, "mixRecordingId", await rtk.startMixRecording(env, meetingId));
  }
}

/** Sets the lesson's recording unless a concurrent call set one first, and stops the loser. */
async function keepFirst(
  env: Env,
  db: Db,
  lessonId: string,
  column: "recordingId" | "mixRecordingId",
  recordingId: string,
): Promise<void> {
  const kept = await db
    .update(lessons)
    .set({ [column]: recordingId })
    .where(and(eq(lessons.id, lessonId), isNull(lessons[column])))
    .returning({ id: lessons.id });
  if (kept.length === 0) await rtk.stopRecording(env, recordingId);
}

/** Ends the lesson for both people and queues the collection of its recordings. Only its tutor can. */
export async function endRoom(env: Env, db: Db, user: User, lessonId: string): Promise<LessonStatus> {
  const lesson = await liveLesson(db, user, lessonId);
  requireTutor(user);
  if (lesson.status === "recording" && lesson.meetUrl) return endLinkedLesson(env, db, lesson);
  if (lesson.status !== "recording" || !lesson.meetingId) return lesson.status;
  const { recordingId, mixRecordingId } = lesson;
  const status: LessonStatus = recordingId ? "processing" : "incomplete";
  const ended = await db
    .update(lessons)
    .set({ endedAt: Date.now(), status })
    .where(and(eq(lessons.id, lesson.id), eq(lessons.status, "recording")))
    .returning({ id: lessons.id });
  if (ended.length === 0) return status;

  await closeOpenTurn(db, lesson);
  if (mixRecordingId) await rtk.stopRecording(env, mixRecordingId);
  if (!recordingId) return status;
  if (mixRecordingId) {
    await enqueue(env, { kind: "collect-mix", lessonId: lesson.id, recordingId: mixRecordingId });
  }
  await rtk.stopRecording(env, recordingId);
  await enqueue(env, { kind: "collect-tracks", lessonId: lesson.id, recordingId });
  return status;
}
