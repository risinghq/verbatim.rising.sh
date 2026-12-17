import { and, eq, isNotNull, isNull } from "drizzle-orm";
import type { LessonStatus } from "@verbatim/contract";
import { liveLesson } from "./access";
import type { Db } from "./db/client";
import { lessons, lessonTracks } from "./db/schema";
import { conflict, Unavailable } from "./errors";
import type { Job } from "./jobs";
import { pairOf, startLesson } from "./lessons";
import * as rtk from "./realtime";
import { keepCaptions, queuePieces, type Track } from "./transcribe";
import type { User } from "./users";

/** The pair's room lesson that is still open, if any. */
async function openRoom(db: Db, tutorId: string, studentId: string) {
  return db
    .select()
    .from(lessons)
    .where(
      and(
        eq(lessons.tutorId, tutorId),
        eq(lessons.studentId, studentId),
        eq(lessons.status, "recording"),
        isNotNull(lessons.meetingId),
      ),
    )
    .get();
}

/**
 * Puts the user in the pair's room. The first of the two to enter starts the
 * lesson and its meeting; the second joins the same one.
 */
export async function enterRoom(
  env: Env,
  db: Db,
  user: User,
): Promise<{ lessonId: string; authToken: string }> {
  const { tutor, student } = await pairOf(db, user);
  let lesson = await openRoom(db, tutor.id, student.id);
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
 * Starts the per-person recording once someone is in the room, since
 * RealtimeKit only records a live meeting. Each later call finds it started.
 */
export async function startRoomRecording(env: Env, db: Db, user: User, lessonId: string): Promise<void> {
  const lesson = await liveLesson(db, user, lessonId);
  if (lesson.status !== "recording" || !lesson.meetingId || lesson.recordingId) return;
  const recordingId = await rtk.startTrackRecording(env, lesson.meetingId);
  const kept = await db
    .update(lessons)
    .set({ recordingId })
    .where(and(eq(lessons.id, lesson.id), isNull(lessons.recordingId)))
    .returning({ id: lessons.id });
  if (kept.length === 0) await rtk.stopRecording(env, recordingId);
}

/** Ends the lesson for both people and queues the collection of its tracks. */
export async function endRoom(env: Env, db: Db, user: User, lessonId: string): Promise<LessonStatus> {
  const lesson = await liveLesson(db, user, lessonId);
  if (lesson.status !== "recording" || !lesson.meetingId) return lesson.status;
  const status: LessonStatus = lesson.recordingId ? "processing" : "incomplete";
  const ended = await db
    .update(lessons)
    .set({ endedAt: Date.now(), status })
    .where(and(eq(lessons.id, lesson.id), eq(lessons.status, "recording")))
    .returning({ id: lessons.id });
  if (ended.length === 0 || !lesson.recordingId) return status;
  await rtk.stopRecording(env, lesson.recordingId);
  await env.JOBS.send({
    kind: "collect-tracks",
    lessonId: lesson.id,
    recordingId: lesson.recordingId,
  } satisfies Job);
  return status;
}

/**
 * Copies each person's audio track into R2 and queues its transcript, with
 * that person as the speaker. RealtimeKit uploads the files some time after
 * the stop, so the job retries until they are there.
 */
export async function collectTracks(
  env: Env,
  db: Db,
  lessonId: string,
  recordingId: string,
  final: boolean,
): Promise<void> {
  const lesson = await db.select().from(lessons).where(eq(lessons.id, lessonId)).get();
  if (lesson?.status !== "processing" || lesson.recordingId !== recordingId || !lesson.meetingId) return;
  const recording = await rtk.getRecording(env, recordingId);
  if (recording.status === "ERRORED") return keepCaptions(env, db, lessonId, recordingId);
  if (recording.status !== "UPLOADED") {
    if (final) return keepCaptions(env, db, lessonId, recordingId);
    throw new Unavailable(`Recording ${recordingId} is ${recording.status}`);
  }
  const speakerOf = await speakerMatcher(env, lesson.meetingId, [lesson.tutorId, lesson.studentId]);
  const tracks: Track[] = [];
  for (const file of rtk.audioTracks(recording)) {
    const audioKey = `lessons/${lessonId}/tracks/${file.name}`;
    const response = await fetch(file.url);
    if (!response.ok) throw new Unavailable(`Track ${file.name}: ${response.status}`);
    await env.AUDIO.put(audioKey, await response.arrayBuffer(), {
      httpMetadata: { contentType: "audio/webm" },
    });
    const offsetMs = file.startedAt === null ? 0 : Math.max(0, file.startedAt - lesson.startedAt);
    tracks.push({ audioKey, speakerId: speakerOf(file.userId), offsetMs });
  }
  await db.delete(lessonTracks).where(eq(lessonTracks.lessonId, lessonId));
  if (tracks.length > 0) {
    await db
      .insert(lessonTracks)
      .values(tracks.map((track, index) => ({ id: `${recordingId}-${index}`, lessonId, ...track })));
  }
  await queuePieces(env, db, lessonId, recordingId, tracks);
}

/**
 * The lesson member a track belongs to. A file names its participant by
 * RealtimeKit's id or by the custom id this app set on joining.
 */
async function speakerMatcher(env: Env, meetingId: string, members: string[]) {
  const participants = await rtk.listParticipants(env, meetingId);
  const memberOf = new Map<string, string>();
  for (const participant of participants) {
    const member = participant.custom_participant_id;
    if (!member || !members.includes(member)) continue;
    memberOf.set(participant.id, member);
    if (participant.user_id) memberOf.set(participant.user_id, member);
  }
  return (fileUserId: string) =>
    memberOf.get(fileUserId) ?? (members.includes(fileUserId) ? fileUserId : null);
}
