import { and, eq, inArray, isNull, like, notLike, or, sql } from "drizzle-orm";
import { batch, type Db } from "./db/client";
import { annotations, lessons, lines, segments, users } from "./db/schema";
import { reason, Unavailable } from "./errors";
import type { Job } from "./jobs";
import { moveLine, moveNote, type Span } from "./reanchor";
import { nextCluster, type Cluster } from "./webm";

const MODEL = "@cf/openai/whisper-large-v3-turbo";
/**
 * Spanish with an English hint keeps both languages in one transcript. Without
 * a language Whisper picks one per piece and translates the other into it.
 */
const LANGUAGE = "es";
const PROMPT = "Clase de inglés. We switch between English y español in the same lesson.";
/**
 * About eight minutes at the extension's 32 kbps. Whisper fails on an hour in
 * one call, and a piece this size returns in about a minute.
 */
const PIECE_BYTES = 2_000_000;
/** Chrome writes a cluster about every 20 KB, so a window this size holds one. */
const WINDOW_BYTES = 65_536;
/** Below this Whisper's segments were invented: words at a cut, or speech on silence. */
const MIN_AVG_LOGPROB = -1;
/** A queue takes at most 100 messages in one sendBatch. */
const MESSAGES_PER_BATCH = 100;

const PAUSE_MS = 1200;
const SENTENCE_MIN_MS = 1500;
const CLAUSE_MAX_MS = 12_000;
const LINE_MAX_MS = 15_000;
/** A multi-row insert stays under D1's 100 bound parameters: 8 columns × 12 rows. */
const ROWS_PER_INSERT = 12;

type Piece = Extract<Job, { kind: "transcribe-piece" }>;
/** A word Whisper heard, in milliseconds after the lesson started. */
type Word = { text: string; startMs: number; endMs: number };
/** What one piece leaves in R2 until the transcript is assembled. */
type Heard = { speakerId: string | null; words: Word[] };
type Caption = { speakerId: string | null; speakerLabel: string | null; startMs: number; endMs: number };

/**
 * One recording of a lesson. A known speaker makes every word theirs; a null
 * speaker is a recording of the whole call, whose words take the speaker of
 * the caption line at that moment.
 */
export type Track = { audioKey: string; speakerId: string | null; offsetMs: number };

/**
 * A run is one attempt at a lesson's transcript: its room recording, or else
 * the last path segment of its uploaded recording. A new upload starts a new
 * run, and the old run's jobs find the lesson no longer waits on them.
 */
const uploadRun = (audioKey: string) => audioKey.slice(audioKey.lastIndexOf("/") + 1);

function runOf(lesson: { recordingId: string | null; audioKey: string | null }): string | null {
  return lesson.recordingId ?? (lesson.audioKey ? uploadRun(lesson.audioKey) : null);
}

/** The lesson rows still waiting on this run. */
function waitsOn(lessonId: string, runId: string) {
  return and(
    eq(lessons.id, lessonId),
    eq(lessons.status, "processing"),
    or(
      eq(lessons.recordingId, runId),
      and(isNull(lessons.recordingId), like(lessons.audioKey, `%/${runId}`)),
    ),
  );
}

/** The lesson, if it still waits on this run's transcript. */
async function pending(db: Db, lessonId: string, runId: string) {
  const lesson = await db.select().from(lessons).where(eq(lessons.id, lessonId)).get();
  return lesson?.status === "processing" && runOf(lesson) === runId ? lesson : null;
}

const piecesPrefix = (lessonId: string, runId: string) => `transcripts/${lessonId}/${runId}/`;

async function readRange(bucket: R2Bucket, key: string, offset: number, length: number) {
  const object = await bucket.get(key, { range: { offset, length } });
  if (!object) throw new Error(`${key} is missing`);
  return new Uint8Array(await object.arrayBuffer());
}

/** Ends the wait with the caption lines the lesson already has, if any. */
export async function keepCaptions(env: Env, db: Db, lessonId: string, runId: string): Promise<void> {
  await db.update(lessons).set({ status: "ready" }).where(waitsOn(lessonId, runId));
  await deletePieces(env.AUDIO, lessonId, runId);
}

async function deletePieces(bucket: R2Bucket, lessonId: string, runId: string): Promise<void> {
  const listed = await bucket.list({ prefix: piecesPrefix(lessonId, runId) });
  if (listed.objects.length > 0) await bucket.delete(listed.objects.map((object) => object.key));
}

type Cut = { headerBytes: number; ranges: { from: number; to: number; startMs: number }[] };

/**
 * Cuts a recording at clusters into ranges of about PIECE_BYTES. A file with
 * no cluster is not a WebM this code can cut, so it gives none.
 */
async function cutTrack(bucket: R2Bucket, audioKey: string): Promise<Cut | null> {
  const stored = await bucket.head(audioKey);
  if (!stored) return null;
  const window = (offset: number) =>
    readRange(bucket, audioKey, offset, Math.min(WINDOW_BYTES, stored.size - offset));
  const first = nextCluster(await window(0));
  if (!first) return null;
  const cuts: Cluster[] = [first];
  for (let target = first.offset + PIECE_BYTES; target < stored.size;) {
    const next = nextCluster(await window(target));
    if (!next) break;
    cuts.push({ offset: target + next.offset, timeMs: next.timeMs });
    target += next.offset + PIECE_BYTES;
  }
  return {
    headerBytes: first.offset,
    ranges: cuts.map((cut, index) => ({
      from: cut.offset,
      to: cuts[index + 1]?.offset ?? stored.size,
      startMs: cut.timeMs,
    })),
  };
}

/**
 * Queues one job per piece of every track. The pieces count across all the
 * tracks, so the last one to finish, whichever track it is from, assembles the
 * transcript. With nothing to cut, the lesson keeps its captions.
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
  if (ranges.length === 0) return keepCaptions(env, db, lessonId, runId);
  const pieces = ranges.map((range, index): Piece => ({
    kind: "transcribe-piece",
    lessonId,
    runId,
    index,
    count: ranges.length,
    ...range,
  }));
  for (let i = 0; i < pieces.length; i += MESSAGES_PER_BATCH) {
    await env.JOBS.sendBatch(pieces.slice(i, i + MESSAGES_PER_BATCH).map((body) => ({ body })));
  }
}

/** Transcribes an uploaded recording of the whole call, whose speakers come from the captions. */
export async function planTranscript(env: Env, db: Db, lessonId: string, audioKey: string): Promise<void> {
  const runId = uploadRun(audioKey);
  const lesson = await pending(db, lessonId, runId);
  if (!lesson) return;
  await queuePieces(env, db, lessonId, runId, [
    { audioKey, speakerId: null, offsetMs: lesson.audioOffsetMs ?? 0 },
  ]);
}

function base64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

/** Whisper's words from startMs on, without the segments it was unsure of. */
function heardWords(output: Ai_Cf_Openai_Whisper_Large_V3_Turbo_Output, startMs: number): Word[] {
  return (output.segments ?? [])
    .filter((segment) => (segment.avg_logprob ?? 0) >= MIN_AVG_LOGPROB)
    .flatMap((segment) => segment.words ?? [])
    .filter((word) => word.word?.trim() && word.start !== undefined && word.end !== undefined)
    .map((word) => ({
      text: word.word!.trim(),
      startMs: startMs + Math.round(word.start! * 1000),
      endMs: startMs + Math.round(word.end! * 1000),
    }));
}

/**
 * Transcribes one piece: the header and its clusters make a file Whisper
 * reads, timed from the piece's first cluster. The last piece to finish
 * writes the lines. A piece that fails on its last attempt leaves the captions.
 */
export async function transcribePiece(env: Env, db: Db, piece: Piece, final: boolean): Promise<void> {
  if (!(await pending(db, piece.lessonId, piece.runId))) return;
  const prefix = piecesPrefix(piece.lessonId, piece.runId);
  try {
    const header = await readRange(env.AUDIO, piece.audioKey, 0, piece.headerBytes);
    const body = await readRange(env.AUDIO, piece.audioKey, piece.from, piece.to - piece.from);
    const file = new Uint8Array(header.length + body.length);
    file.set(header);
    file.set(body, header.length);
    const output = await env.AI.run(MODEL, {
      audio: base64(file),
      language: LANGUAGE,
      initial_prompt: PROMPT,
      vad_filter: true,
    }).catch((cause: unknown) => {
      throw new Unavailable(reason(cause, "Whisper failed"));
    });
    const heard: Heard = {
      speakerId: piece.speakerId,
      words: heardWords(output, piece.offsetMs + piece.startMs),
    };
    await env.AUDIO.put(`${prefix}${piece.index}.json`, JSON.stringify(heard));
  } catch (cause) {
    if (!final) throw cause;
    console.error(`transcribing ${piece.lessonId} piece ${piece.index} failed`, cause);
    return keepCaptions(env, db, piece.lessonId, piece.runId);
  }
  const listed = await env.AUDIO.list({ prefix });
  if (listed.objects.length < piece.count) return;
  await assemble(env, db, piece.lessonId, piece.runId, listed.objects);
}

/** The speaker of the caption line around a moment, or the nearest one within three seconds. */
function speakerAt(captions: Caption[], atMs: number): Caption | null {
  let best: Caption | null = null;
  let bestDistance = 3000;
  for (const caption of captions) {
    const distance = atMs < caption.startMs ? caption.startMs - atMs : Math.max(0, atMs - caption.endMs);
    if (distance < bestDistance) {
      best = caption;
      bestDistance = distance;
    }
  }
  return best;
}

type Line = { words: Word[]; speaker: Caption | null };

/**
 * Groups words into transcript lines. A line ends at a pause, a change of
 * speaker, a sentence end, or a clause end once it runs long.
 */
function groupLines(words: Word[], speakerOf: (word: Word) => Caption | null): Line[] {
  const grouped: Line[] = [];
  let current: Line | null = null;
  let speaker: Caption | null = null;
  for (const word of words) {
    speaker = speakerOf(word) ?? speaker;
    const last = current?.words.at(-1);
    const changed = current?.speaker && speaker && current.speaker.speakerLabel !== speaker.speakerLabel;
    if (!current || !last || word.startMs - last.endMs > PAUSE_MS || changed) {
      current = { words: [], speaker };
      grouped.push(current);
    }
    current.words.push(word);
    current.speaker ??= speaker;
    const span = word.endMs - current.words[0]!.startMs;
    if (
      (/[.?!]$/.test(word.text) && span >= SENTENCE_MIN_MS) ||
      (/[,;:]$/.test(word.text) && span >= CLAUSE_MAX_MS) ||
      span >= LINE_MAX_MS
    ) {
      current = null;
    }
  }
  return grouped;
}

/**
 * The lines of every track, in time order. A known speaker's words are
 * grouped on their own, so two people talking at once make two lines.
 */
function transcriptLines(parts: Heard[], captions: Caption[], names: Map<string, string>): Line[] {
  const bySpeaker = new Map<string | null, Word[]>();
  for (const part of parts)
    bySpeaker.set(part.speakerId, [...(bySpeaker.get(part.speakerId) ?? []), ...part.words]);
  return [...bySpeaker]
    .flatMap(([speakerId, heard]) => {
      const words = heard.toSorted((a, b) => a.startMs - b.startMs);
      if (speakerId === null) {
        return groupLines(words, (word) => speakerAt(captions, (word.startMs + word.endMs) / 2));
      }
      const speaker: Caption = {
        speakerId,
        speakerLabel: names.get(speakerId) ?? null,
        startMs: 0,
        endMs: 0,
      };
      return groupLines(words, () => speaker);
    })
    .toSorted((a, b) => a.words[0]!.startMs - b.words[0]!.startMs);
}

type Note = { id: string; lineId: string; charStart: number | null; charEnd: number | null };
type Tag = { id: string; startLineId: string; endLineId: string };

/** The updates that put each note and answer tag on the new line that holds its words. */
function moves(old: Span[], next: Span[], notes: Note[], tags: Tag[], db: Db) {
  const byId = new Map(old.map((line) => [line.id, line]));
  const updates = [];
  for (const note of notes) {
    const line = byId.get(note.lineId);
    const anchor = line && moveNote(line, note, next);
    if (anchor) updates.push(db.update(annotations).set(anchor).where(eq(annotations.id, note.id)));
  }
  for (const tag of tags) {
    const first = byId.get(tag.startLineId);
    const last = byId.get(tag.endLineId);
    const start = first && moveLine(first, next);
    const end = last && moveLine(last, next);
    if (!start || !end) continue;
    const [from, to] = start.ord <= end.ord ? [start, end] : [end, start];
    updates.push(
      db
        .update(segments)
        .set({ startLineId: from.id, endLineId: to.id, startOrd: from.ord, endOrd: to.ord })
        .where(eq(segments.id, tag.id)),
    );
  }
  return updates;
}

/**
 * Replaces the lesson's lines with the transcript in one batch. Ids come from
 * the run, so two pieces that finish together write the same rows once.
 */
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
  if (parts.every((part) => part.words.length === 0)) return keepCaptions(env, db, lessonId, runId);
  const prefix = `${runId}-`;
  const old = notLike(lines.id, `${prefix}%`);
  const [captions, notes, tags, members] = await Promise.all([
    db
      .select()
      .from(lines)
      .where(and(eq(lines.lessonId, lessonId), old)),
    db
      .select({
        id: annotations.id,
        lineId: annotations.lineId,
        charStart: annotations.charStart,
        charEnd: annotations.charEnd,
      })
      .from(annotations)
      .where(eq(annotations.lessonId, lessonId)),
    db
      .select({ id: segments.id, startLineId: segments.startLineId, endLineId: segments.endLineId })
      .from(segments)
      .where(eq(segments.lessonId, lessonId)),
    db
      .select({ id: users.id, name: users.name })
      .from(users)
      .where(inArray(users.id, [lesson.tutorId, lesson.studentId])),
  ]);
  const names = new Map(members.map((member) => [member.id, member.name]));
  const rows = transcriptLines(parts, captions, names).map((line, ord) => ({
    id: `${prefix}${ord}`,
    lessonId,
    speakerId: line.speaker?.speakerId ?? null,
    speakerLabel: line.speaker?.speakerLabel ?? null,
    text: line.words.map((word) => word.text).join(" "),
    startMs: line.words[0]!.startMs,
    endMs: line.words.at(-1)!.endMs,
    ord,
  }));
  const inserts = [];
  for (let i = 0; i < rows.length; i += ROWS_PER_INSERT) {
    inserts.push(
      db
        .insert(lines)
        .values(rows.slice(i, i + ROWS_PER_INSERT))
        .onConflictDoNothing(),
    );
  }
  // The notes and answer tags move onto the new lines before the old ones go,
  // since deleting a line deletes its notes and their cards. The old lines
  // first step aside from the orders the new ones take.
  await batch(db, [
    db
      .update(lines)
      .set({ ord: sql`-${lines.ord} - 1` })
      .where(and(eq(lines.lessonId, lessonId), old)),
    ...inserts,
    ...moves(captions, rows, notes, tags, db),
    db.delete(lines).where(and(eq(lines.lessonId, lessonId), old)),
    db.update(lessons).set({ status: "ready" }).where(waitsOn(lessonId, runId)),
  ]);
  await deletePieces(env.AUDIO, lessonId, runId);
}
