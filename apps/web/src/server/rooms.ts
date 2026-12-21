import { and, eq, isNotNull, isNull } from "drizzle-orm";
import type { LessonStatus } from "@verbatim/contract";
import { liveLesson } from "./access";
import type { Db } from "./db/client";
import { lessons, lessonTracks, users } from "./db/schema";
import { conflict, Unavailable } from "./errors";
import type { Job } from "./jobs";
import { pairOf, startLesson } from "./lessons";
import * as rtk from "./realtime";
import { endRun, queuePieces, type Track } from "./transcribe";
import { closeOpenTurn } from "./turns";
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
  const { tutor, student } = await pairOf(db, user);
  if (user.roomNoticeAt === null) {
    if (!acceptsNotice) throw conflict("Read the room notice before you enter");
    await db
      .update(users)
      .set({ roomNoticeAt: Date.now() })
      .where(and(eq(users.id, user.id), isNull(users.roomNoticeAt)));
  }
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
  if (ended.length === 0) return status;
  await closeOpenTurn(db, lesson.id);
  if (lesson.mixRecordingId) {
    await rtk.stopRecording(env, lesson.mixRecordingId);
    if (lesson.recordingId) {
      await env.JOBS.send({
        kind: "collect-mix",
        lessonId: lesson.id,
        recordingId: lesson.mixRecordingId,
      } satisfies Job);
    }
  }
  if (!lesson.recordingId) return status;
  await rtk.stopRecording(env, lesson.recordingId);
  await env.JOBS.send({
    kind: "collect-tracks",
    lessonId: lesson.id,
    recordingId: lesson.recordingId,
  } satisfies Job);
  return status;
}

/**
 * Copies the room's mixed recording into R2 as the lesson's audio. Line times
 * count from the track recording's start, so the mix's offset is how long
 * after that it started. RealtimeKit uploads the file some time after the
 * stop, so the job retries until it is there.
 */
export async function collectMix(
  env: Env,
  db: Db,
  lessonId: string,
  mixId: string,
  final: boolean,
): Promise<void> {
  const lesson = await db.select().from(lessons).where(eq(lessons.id, lessonId)).get();
  if (!lesson?.recordingId || lesson.mixRecordingId !== mixId || lesson.audioKey) return;
  const mix = await rtk.getRecording(env, mixId);
  if (mix.status === "ERRORED") return;
  if (mix.status !== "UPLOADED" || !mix.audio_download_url) {
    if (final) return;
    throw new Unavailable(`Recording ${mixId} is ${mix.status}`);
  }
  const tracks = await rtk.getRecording(env, lesson.recordingId);
  const response = await fetch(mix.audio_download_url);
  if (!response.ok) throw new Unavailable(`Mixed recording ${mixId}: ${response.status}`);
  const audioKey = `lessons/${lessonId}/audio.m4a`;
  await env.AUDIO.put(audioKey, await response.arrayBuffer(), {
    httpMetadata: { contentType: "audio/mp4" },
  });
  const startedAt = Date.parse(mix.started_time ?? "");
  const durationMs = Date.parse(mix.stopped_time ?? "") - startedAt;
  const offsetMs = startedAt - Date.parse(tracks.started_time ?? "");
  await db
    .update(lessons)
    .set({
      audioKey,
      audioType: "audio/mp4",
      audioDurationMs: Number.isFinite(durationMs) ? durationMs : null,
      audioOffsetMs: Number.isFinite(offsetMs) ? offsetMs : 0,
    })
    .where(and(eq(lessons.id, lessonId), isNull(lessons.audioKey)));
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
  if (recording.status === "ERRORED") return endRun(env, db, lessonId, recordingId);
  if (recording.status !== "UPLOADED") {
    if (final) return endRun(env, db, lessonId, recordingId);
    throw new Unavailable(`Recording ${recordingId} is ${recording.status}`);
  }
  // Line times count from the recording's start, the first moment any track holds.
  const recordedAt = Date.parse(recording.started_time ?? "");
  const joins = recording.session_id
    ? await rtk.peerJoins(env, recording.session_id)
    : new Map<string, number>();
  const members = [lesson.tutorId, lesson.studentId];
  const tracks: Track[] = [];
  for (const file of rtk.audioTracks(recording)) {
    const audioKey = `lessons/${lessonId}/tracks/${file.name}`;
    const response = await fetch(file.url);
    if (!response.ok) throw new Unavailable(`Track ${file.name}: ${response.status}`);
    await env.AUDIO.put(audioKey, await response.arrayBuffer(), {
      httpMetadata: { contentType: "audio/webm" },
    });
    const joinedAt = (file.peerId && joins.get(file.peerId)) || recordedAt;
    const offsetMs = Number.isFinite(recordedAt) ? Math.max(0, joinedAt - recordedAt) : 0;
    const speakerId = file.userId && members.includes(file.userId) ? file.userId : null;
    tracks.push({ audioKey, speakerId, offsetMs });
  }
  await db.delete(lessonTracks).where(eq(lessonTracks.lessonId, lessonId));
  if (tracks.length > 0) {
    await db
      .insert(lessonTracks)
      .values(tracks.map((track, index) => ({ id: `${recordingId}-${index}`, lessonId, ...track })));
  }
  await queuePieces(env, db, lessonId, recordingId, tracks);
}
