import { and, eq, isNull } from "drizzle-orm";
import type { Db } from "../db/client";
import { lessons, lessonTracks } from "../db/schema";
import { Unavailable } from "../errors";
import { lessonGuests } from "../lesson/guests";
import * as rtk from "../lesson/realtime";
import { endRun, queuePieces, type Track } from "./transcribe";
import { playingMs } from "./webm";

/** The file behind a RealtimeKit link, which may not answer yet. */
async function download(url: string, what: string): Promise<ArrayBuffer> {
  const response = await fetch(url);
  if (!response.ok) throw new Unavailable(`${what}: ${response.status}`);
  return response.arrayBuffer();
}

/**
 * Copies the room's mixed recording into R2 as the lesson's audio. RealtimeKit
 * uploads a recording some time after its stop, so both collections retry
 * until theirs is there.
 */
export async function collectMix(
  env: Env,
  db: Db,
  lessonId: string,
  mixId: string,
  final: boolean,
): Promise<void> {
  const lesson = await db.select().from(lessons).where(eq(lessons.id, lessonId)).get();
  if (!lesson || lesson.mixRecordingId !== mixId || lesson.audioKey) return;
  const mix = await rtk.getRecording(env, mixId);
  if (mix.status === "ERRORED") return;
  if (mix.status !== "UPLOADED" || !mix.audio_download_url) {
    if (final) return;
    throw new Unavailable(`Recording ${mixId} is ${mix.status}`);
  }
  const audioKey = `lessons/${lessonId}/audio.m4a`;
  await env.AUDIO.put(audioKey, await download(mix.audio_download_url, `Mixed recording ${mixId}`), {
    httpMetadata: { contentType: "audio/mp4" },
  });
  const startedAt = Date.parse(mix.started_time ?? "");
  const durationMs = Date.parse(mix.stopped_time ?? "") - startedAt;
  const offsetMs = startedAt - lesson.startedAt;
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
 * How long after the recording's start a track begins. It can begin seconds
 * after both that start and the person's join, even for someone already in the
 * room, and nothing reports when. It ends when they leave or the recording
 * stops, so its length gives its start.
 */
function trackStartMs(
  recording: { startedAt: number; stoppedAt: number },
  peer: rtk.PeerTimes | undefined,
  lengthMs: number | null,
): number {
  if (!peer) return 0;
  const earliest = Math.max(recording.startedAt, peer.joinedAt);
  const endedAt = Math.min(recording.stoppedAt, peer.leftAt ?? Infinity);
  const startedAt = lengthMs === null || Number.isNaN(endedAt) ? earliest : endedAt - lengthMs;
  return Math.max(earliest, startedAt) - recording.startedAt;
}

/** Copies each person's audio track into R2 and queues its transcript, with that person as the speaker. */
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

  const recorded = {
    startedAt: Date.parse(recording.started_time ?? ""),
    stoppedAt: Date.parse(recording.stopped_time ?? ""),
  };
  const peers = recording.session_id
    ? await rtk.peerTimes(env, recording.session_id)
    : new Map<string, rtk.PeerTimes>();
  const guests = await lessonGuests(db, lessonId);
  const members = [lesson.tutorId, lesson.studentId, ...guests.map((guest) => guest.id)];
  const tracks: Track[] = [];
  for (const file of rtk.audioTracks(recording)) {
    const audioKey = `lessons/${lessonId}/tracks/${file.name}`;
    const audio = await download(file.url, `Track ${file.name}`);
    await env.AUDIO.put(audioKey, audio, { httpMetadata: { contentType: "audio/webm" } });
    const peer = file.peerId ? peers.get(file.peerId) : undefined;
    const startMs = trackStartMs(recorded, peer, playingMs(new Uint8Array(audio)));
    // Line times count from the lesson's start, as live lines and turns do.
    const offsetMs = Number.isFinite(recorded.startedAt)
      ? recorded.startedAt - lesson.startedAt + startMs
      : 0;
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
