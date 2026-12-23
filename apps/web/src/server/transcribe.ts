import { and, eq } from "drizzle-orm";
import type { Db } from "./db/client";
import { lessons } from "./db/schema";
import { enqueueAll, type TranscribePiece as Piece } from "./queue";
import { replaceLines, type Heard } from "./transcript";
import { nextCluster } from "./webm";
import { hear, type Word } from "./whisper";

/**
 * About eight minutes of Opus speech at 32 kbps. Whisper fails on an hour in
 * one call, and a piece this size returns in about a minute.
 */
const PIECE_BYTES = 2_000_000;
/** A WebM writes a cluster about every 20 KB, so a window this size holds the three a cut needs. */
const WINDOW_BYTES = 131_072;

/** One person's recording in a room lesson. A null speaker matched no member of the lesson. */
export type Track = { audioKey: string; speakerId: string | null; offsetMs: number };

/**
 * A run is one attempt at a lesson's transcript, named by its room recording.
 * A newer recording leaves the old run's jobs with nothing to wait on them.
 */
const waitsOn = (lessonId: string, runId: string) =>
  and(eq(lessons.id, lessonId), eq(lessons.status, "processing"), eq(lessons.recordingId, runId));

/** The lesson, if it still waits on this run's transcript. */
async function pending(db: Db, lessonId: string, runId: string) {
  return (await db.select().from(lessons).where(waitsOn(lessonId, runId)).get()) ?? null;
}

const endWait = (db: Db, lessonId: string, runId: string) =>
  db.update(lessons).set({ status: "ready" }).where(waitsOn(lessonId, runId));

const piecesPrefix = (lessonId: string, runId: string) => `transcripts/${lessonId}/${runId}/`;

async function readRange(bucket: R2Bucket, key: string, offset: number, length: number) {
  const object = await bucket.get(key, { range: { offset, length } });
  if (!object) throw new Error(`${key} is missing`);
  return new Uint8Array(await object.arrayBuffer());
}

/** Ends the wait with whatever lines the lesson already has, which may be none. */
export async function endRun(env: Env, db: Db, lessonId: string, runId: string): Promise<void> {
  await endWait(db, lessonId, runId);
  await deletePieces(env.AUDIO, lessonId, runId);
}

async function deletePieces(bucket: R2Bucket, lessonId: string, runId: string): Promise<void> {
  const listed = await bucket.list({ prefix: piecesPrefix(lessonId, runId) });
  if (listed.objects.length > 0) await bucket.delete(listed.objects.map((object) => object.key));
}

type Range = Pick<Piece, "from" | "to" | "startMs" | "keepFromMs" | "keepToMs">;
type Cut = { headerBytes: number; ranges: Range[] };

/**
 * Cuts a recording at clusters into ranges of about PIECE_BYTES. Whisper
 * garbles a word cut in half, so two neighbours share the two clusters around
 * their seam, and each keeps only the words on its side of it. A file with no
 * cluster is not a WebM this code can cut, so it gives none.
 */
async function cutTrack(bucket: R2Bucket, audioKey: string): Promise<Cut | null> {
  const stored = await bucket.head(audioKey);
  if (!stored) return null;
  const window = (offset: number) =>
    readRange(bucket, audioKey, offset, Math.min(WINDOW_BYTES, stored.size - offset));
  const first = nextCluster(await window(0));
  if (!first) return null;
  const ranges: Range[] = [];
  let range: Range = { from: first.offset, to: stored.size, startMs: first.timeMs };
  for (let target = first.offset + PIECE_BYTES; target < stored.size;) {
    const bytes = await window(target);
    const start = nextCluster(bytes);
    if (!start) break;
    // Near the end of the file the later clusters may be missing, and the pieces share less.
    const seam = nextCluster(bytes, start.offset + 1) ?? start;
    const end = nextCluster(bytes, seam.offset + 1) ?? seam;
    ranges.push({ ...range, to: target + end.offset, keepToMs: seam.timeMs });
    range = {
      from: target + start.offset,
      to: stored.size,
      startMs: start.timeMs,
      keepFromMs: seam.timeMs,
    };
    target += start.offset + PIECE_BYTES;
  }
  return { headerBytes: first.offset, ranges: [...ranges, range] };
}

/**
 * Queues one job per piece of every track. The pieces count across all the
 * tracks, so the last one to finish, whichever track it is from, writes the
 * transcript. With nothing to cut, the run ends with the lines the lesson has.
 */
export async function queuePieces(
  env: Env,
  db: Db,
  lessonId: string,
  runId: string,
  tracks: Track[],
): Promise<void> {
  const cuts = await Promise.all(
    tracks.map(async (track) => ({ track, cut: await cutTrack(env.AUDIO, track.audioKey) })),
  );
  const ranges = cuts.flatMap(({ track, cut }) =>
    cut ? cut.ranges.map((range) => ({ ...track, ...range, headerBytes: cut.headerBytes })) : [],
  );
  if (ranges.length === 0) return endRun(env, db, lessonId, runId);
  await enqueueAll(
    env,
    ranges.map((range, index) => ({
      kind: "transcribe-piece",
      lessonId,
      runId,
      index,
      count: ranges.length,
      ...range,
    })),
  );
}

/** The header and the piece's clusters, which together make a file Whisper reads. */
async function readPiece(bucket: R2Bucket, piece: Piece): Promise<Uint8Array> {
  const header = await readRange(bucket, piece.audioKey, 0, piece.headerBytes);
  const body = await readRange(bucket, piece.audioKey, piece.from, piece.to - piece.from);
  const file = new Uint8Array(header.length + body.length);
  file.set(header);
  file.set(body, header.length);
  return file;
}

/** The words on the piece's side of its seams, judged by the middle of each word. */
function ownWords(words: Word[], { offsetMs, keepFromMs, keepToMs }: Piece): Word[] {
  return words.filter((word) => {
    const middleMs = (word.startMs + word.endMs) / 2 - offsetMs;
    return middleMs >= (keepFromMs ?? 0) && middleMs < (keepToMs ?? Infinity);
  });
}

/**
 * Transcribes one piece, and writes the transcript when it is the last to
 * finish. A piece that fails on its last attempt ends the run.
 */
export async function transcribePiece(env: Env, db: Db, piece: Piece, final: boolean): Promise<void> {
  const { lessonId, runId } = piece;
  if (!(await pending(db, lessonId, runId))) return;
  const prefix = piecesPrefix(lessonId, runId);
  try {
    const file = await readPiece(env.AUDIO, piece);
    const words = ownWords(await hear(env, file, piece.offsetMs + piece.startMs), piece);
    const heard: Heard = { speakerId: piece.speakerId, words };
    await env.AUDIO.put(`${prefix}${piece.index}.json`, JSON.stringify(heard));
  } catch (cause) {
    if (!final) throw cause;
    console.error(`transcribing ${lessonId} piece ${piece.index} failed`, cause);
    return endRun(env, db, lessonId, runId);
  }
  const listed = await env.AUDIO.list({ prefix });
  if (listed.objects.length < piece.count) return;
  await assemble(env, db, lessonId, runId, listed.objects);
}

async function assemble(
  env: Env,
  db: Db,
  lessonId: string,
  runId: string,
  objects: R2Object[],
): Promise<void> {
  const lesson = await pending(db, lessonId, runId);
  if (!lesson) return;
  const parts = await Promise.all(
    objects.map(async (object): Promise<Heard> => {
      const stored = await env.AUDIO.get(object.key);
      return stored ? await stored.json() : { speakerId: null, words: [] };
    }),
  );
  if (parts.some((part) => part.words.length > 0)) {
    await replaceLines(db, lesson, runId, parts, endWait(db, lessonId, runId));
    await deletePieces(env.AUDIO, lessonId, runId);
  } else {
    await endRun(env, db, lessonId, runId);
  }
}
