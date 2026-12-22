import { and, eq, inArray, notLike, sql } from "drizzle-orm";
import { align, words as textWords } from "../lib/align";
import { batch, type Db } from "./db/client";
import { annotations, inkStrokes, lessons, lessonTracks, lines, segments, users } from "./db/schema";
import { reason, Unavailable } from "./errors";
import { lessonGuests } from "./guests";
import type { Job } from "./jobs";
import { moveLine, moveNote, moveWords, type Span } from "./reanchor";
import { nextCluster } from "./webm";

const MODEL = "@cf/openai/whisper-large-v3-turbo";
/**
 * Spanish with an English hint keeps both languages in one transcript. Without
 * a language Whisper picks one per piece and translates the other into it.
 */
const LANGUAGE = "es";
const PROMPT = "Clase de inglés. We switch between English y español in the same lesson.";
/**
 * About eight minutes of Opus speech at 32 kbps. Whisper fails on an hour in
 * one call, and a piece this size returns in about a minute.
 */
const PIECE_BYTES = 2_000_000;
/** A WebM writes a cluster about every 20 KB, so a window this size holds the three a cut needs. */
const WINDOW_BYTES = 131_072;
/** Below this Whisper's segments were invented: words at a cut, or speech on silence. */
const MIN_AVG_LOGPROB = -1;
/** On a hum Whisper repeats its prompt, less surely than it hears a person say the same words. */
const MIN_PROMPT_LOGPROB = -0.8;
/** A queue takes at most 100 messages in one sendBatch. */
const MESSAGES_PER_BATCH = 100;

const PAUSE_MS = 1200;
const SENTENCE_MIN_MS = 1500;
const CLAUSE_MAX_MS = 12_000;
const LINE_MAX_MS = 15_000;
/** How far apart the live line and the recording may time the same words. */
const LIVE_DRIFT_MS = 2000;
/** A multi-row insert stays under D1's 100 bound parameters: 8 columns × 12 rows. */
const ROWS_PER_INSERT = 12;

type Piece = Extract<Job, { kind: "transcribe-piece" }>;
/** A word Whisper heard, in milliseconds after the lesson started. */
export type Word = { text: string; startMs: number; endMs: number };
/** What one piece leaves in R2 until the transcript is assembled. */
type Heard = { speakerId: string | null; words: Word[] };

/** One person's recording in a room lesson. A null speaker matched no member of the lesson. */
export type Track = { audioKey: string; speakerId: string | null; offsetMs: number };

/**
 * A run is one attempt at a lesson's transcript, named by its room recording.
 * A newer recording leaves the old run's jobs with nothing to wait on them.
 */
function waitsOn(lessonId: string, runId: string) {
  return and(eq(lessons.id, lessonId), eq(lessons.status, "processing"), eq(lessons.recordingId, runId));
}

/** The lesson, if it still waits on this run's transcript. */
async function pending(db: Db, lessonId: string, runId: string) {
  return (await db.select().from(lessons).where(waitsOn(lessonId, runId)).get()) ?? null;
}

const piecesPrefix = (lessonId: string, runId: string) => `transcripts/${lessonId}/${runId}/`;

async function readRange(bucket: R2Bucket, key: string, offset: number, length: number) {
  const object = await bucket.get(key, { range: { offset, length } });
  if (!object) throw new Error(`${key} is missing`);
  return new Uint8Array(await object.arrayBuffer());
}

/** Ends the wait with whatever lines the lesson already has, which may be none. */
export async function endRun(env: Env, db: Db, lessonId: string, runId: string): Promise<void> {
  await db.update(lessons).set({ status: "ready" }).where(waitsOn(lessonId, runId));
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
 * tracks, so the last one to finish, whichever track it is from, assembles the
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

function base64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

type WhisperOutput = Ai_Cf_Openai_Whisper_Large_V3_Turbo_Output;

/** Whether a segment is speech, and not words Whisper made up. */
function isSpeech(segment: NonNullable<WhisperOutput["segments"]>[number]): boolean {
  const logprob = segment.avg_logprob ?? 0;
  const text = (segment.words ?? []).map((word) => word.word?.trim()).join(" ");
  return logprob >= (PROMPT.startsWith(text) ? MIN_PROMPT_LOGPROB : MIN_AVG_LOGPROB);
}

/** Whisper's words from startMs on, without the segments it made up. */
function heardWords(output: WhisperOutput, startMs: number): Word[] {
  return (output.segments ?? [])
    .filter(isSpeech)
    .flatMap((segment) => segment.words ?? [])
    .filter((word) => word.word?.trim() && word.start !== undefined && word.end !== undefined)
    .map((word) => ({
      text: word.word!.trim(),
      startMs: startMs + Math.round(word.start! * 1000),
      endMs: startMs + Math.round(word.end! * 1000),
    }));
}

/** The words Whisper hears in an audio file that starts startMs into the lesson. */
export async function hear(env: Env, file: Uint8Array, startMs: number): Promise<Word[]> {
  const output = await env.AI.run(MODEL, {
    audio: base64(file),
    language: LANGUAGE,
    initial_prompt: PROMPT,
    vad_filter: true,
  }).catch((cause: unknown) => {
    throw new Unavailable(reason(cause, "Whisper failed"));
  });
  return heardWords(output, startMs);
}

/** The words on the piece's side of its seams, judged by the middle of each word. */
function ownWords(words: Word[], { offsetMs, keepFromMs, keepToMs }: Piece): Word[] {
  return words.filter((word) => {
    const middleMs = (word.startMs + word.endMs) / 2 - offsetMs;
    return middleMs >= (keepFromMs ?? 0) && middleMs < (keepToMs ?? Infinity);
  });
}

/**
 * Transcribes one piece: the header and its clusters make a file Whisper
 * reads, timed from the piece's first cluster. The last piece to finish
 * writes the lines. A piece that fails on its last attempt ends the run.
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
    const heard: Heard = {
      speakerId: piece.speakerId,
      words: ownWords(await hear(env, file, piece.offsetMs + piece.startMs), piece),
    };
    await env.AUDIO.put(`${prefix}${piece.index}.json`, JSON.stringify(heard));
  } catch (cause) {
    if (!final) throw cause;
    console.error(`transcribing ${piece.lessonId} piece ${piece.index} failed`, cause);
    return endRun(env, db, piece.lessonId, piece.runId);
  }
  const listed = await env.AUDIO.list({ prefix });
  if (listed.objects.length < piece.count) return;
  await assemble(env, db, piece.lessonId, piece.runId, listed.objects);
}

export type Line = { speakerId: string | null; words: Word[] };

/**
 * Groups one speaker's words, in time order, into transcript lines. A line
 * ends at a pause, a sentence end, or a clause end once it runs long.
 */
export function groupLines(speakerId: string | null, words: Word[]): Line[] {
  const grouped: Line[] = [];
  let current: Line | null = null;
  for (const word of words) {
    const last = current?.words.at(-1);
    if (!current || !last || word.startMs - last.endMs > PAUSE_MS) {
      current = { speakerId, words: [] };
      grouped.push(current);
    }
    current.words.push(word);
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
 * The lines of every track, in time order. Each speaker's words are grouped
 * on their own, so two people talking at once make two lines.
 */
function transcriptLines(parts: Heard[]): Line[] {
  const bySpeaker = new Map<string | null, Word[]>();
  for (const part of parts)
    bySpeaker.set(part.speakerId, [...(bySpeaker.get(part.speakerId) ?? []), ...part.words]);
  return [...bySpeaker]
    .flatMap(([speakerId, heard]) =>
      groupLines(
        speakerId,
        heard.toSorted((a, b) => a.startMs - b.startMs),
      ),
    )
    .toSorted((a, b) => a.words[0]!.startMs - b.words[0]!.startMs);
}

type Note = { id: string; lineId: string; charStart: number | null; charEnd: number | null };
type Tag = { id: string; startLineId: string; endLineId: string };
type Stroke = { id: string; lineId: string; charStart: number; charEnd: number };
type Marks = { notes: Note[]; tags: Tag[]; strokes: Stroke[] };

/**
 * The updates that put each note, answer tag and ink stroke on the new line
 * that holds its words. A stroke whose words are gone goes with its old line.
 */
function moves(old: Span[], next: Span[], marks: Marks, db: Db) {
  const { notes, tags, strokes } = marks;
  const byId = new Map(old.map((line) => [line.id, line]));
  const updates = [];
  for (const note of notes) {
    const line = byId.get(note.lineId);
    const anchor = line && moveNote(line, note, next);
    if (anchor) updates.push(db.update(annotations).set(anchor).where(eq(annotations.id, note.id)));
  }
  for (const stroke of strokes) {
    const line = byId.get(stroke.lineId);
    const anchor = line && moveWords(line, stroke, next);
    if (anchor) updates.push(db.update(inkStrokes).set(anchor).where(eq(inkStrokes.id, stroke.id)));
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

const keys = (text: string) => textWords(text).map((word) => word.key);

type LiveLine = { speakerId: string | null; text: string; startMs: number; endMs: number };

/**
 * The part of a live line that no recording holds: null, the whole line, or its
 * first words when its speaker's track began while they spoke. A track's offset
 * can be a second late, so a line just before it counts as recorded too when most
 * of its words are heard near its time.
 */
function unrecordedPart<T extends LiveLine>(
  line: T,
  tracks: { speakerId: string | null; offsetMs: number }[],
  parts: Heard[],
): T | null {
  const beganBy = (ms: number) =>
    tracks.some((track) => track.speakerId === line.speakerId && track.offsetMs <= ms);
  if (beganBy(line.startMs)) return null;
  const near = parts
    .filter((part) => part.speakerId === line.speakerId)
    .flatMap((part) => part.words)
    .filter(
      (word) => word.endMs >= line.startMs - LIVE_DRIFT_MS && word.startMs <= line.endMs + LIVE_DRIFT_MS,
    )
    .toSorted((a, b) => a.startMs - b.startMs);
  const said = textWords(line.text);
  const recorded = keys(near.map((word) => word.text).join(" "));
  const pairs = align(
    said.map((word) => word.key),
    recorded,
    "fit",
  ).flatMap(({ a, b }) => (a === null || b === null ? [] : [{ word: said[a]!, heard: recorded[b]! }]));
  const matched = pairs.filter(({ word, heard }) => word.key === heard);
  if (!beganBy((line.startMs + line.endMs) / 2) && matched.length <= said.length / 2) return line;
  const first = pairs[0]?.word;
  if (!first) return line;
  if (first === said[0]) return null;
  return {
    ...line,
    text: line.text.slice(0, first.start).trim(),
    endMs: Math.min(line.endMs, near[0]!.startMs),
  };
}

/**
 * Replaces the lesson's lines with the transcript in one batch. Words said
 * before their speaker's track began are in no recording, so the transcript
 * takes them from the live lines. Ids come from the run, so two pieces that
 * finish together write the same rows once. A later run over the same lesson
 * moves the notes off the earlier run's lines.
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
  if (parts.every((part) => part.words.length === 0)) return endRun(env, db, lessonId, runId);
  const prefix = `${runId}-`;
  const old = notLike(lines.id, `${prefix}%`);
  const [earlier, tracks, notes, tags, strokes, members, guests] = await Promise.all([
    db
      .select()
      .from(lines)
      .where(and(eq(lines.lessonId, lessonId), old)),
    db
      .select({ speakerId: lessonTracks.speakerId, offsetMs: lessonTracks.offsetMs })
      .from(lessonTracks)
      .where(eq(lessonTracks.lessonId, lessonId)),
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
      .select({
        id: inkStrokes.id,
        lineId: inkStrokes.lineId,
        charStart: inkStrokes.charStart,
        charEnd: inkStrokes.charEnd,
      })
      .from(inkStrokes)
      .where(eq(inkStrokes.lessonId, lessonId)),
    db
      .select({ id: users.id, name: users.name })
      .from(users)
      .where(inArray(users.id, [lesson.tutorId, lesson.studentId])),
    lessonGuests(db, lessonId),
  ]);
  const names = new Map([...members, ...guests].map((person) => [person.id, person.name]));
  const transcript = transcriptLines(parts).map((line) => ({
    speakerId: line.speakerId,
    speakerLabel: line.speakerId ? (names.get(line.speakerId) ?? null) : null,
    text: line.words.map((word) => word.text).join(" "),
    startMs: line.words[0]!.startMs,
    endMs: line.words.at(-1)!.endMs,
  }));
  // A lesson with no tracks on record has nothing to say what they missed.
  const unrecorded =
    tracks.length > 0 ? earlier.flatMap((line) => unrecordedPart(line, tracks, parts) ?? []) : [];
  const rows = [
    ...unrecorded.map(({ speakerId, speakerLabel, text, startMs, endMs }) => ({
      speakerId,
      speakerLabel,
      text,
      startMs,
      endMs,
    })),
    ...transcript,
  ]
    .toSorted((a, b) => a.startMs - b.startMs)
    .map((line, ord) => ({ ...line, id: `${prefix}${ord}`, lessonId, ord }));
  const inserts = [];
  for (let i = 0; i < rows.length; i += ROWS_PER_INSERT) {
    inserts.push(
      db
        .insert(lines)
        .values(rows.slice(i, i + ROWS_PER_INSERT))
        .onConflictDoNothing(),
    );
  }
  // The notes, answer tags and ink move onto the new lines before the old ones
  // go, since deleting a line deletes its notes, cards and strokes. The old lines
  // first step aside from the orders the new ones take.
  await batch(db, [
    db
      .update(lines)
      .set({ ord: sql`-${lines.ord} - 1` })
      .where(and(eq(lines.lessonId, lessonId), old)),
    ...inserts,
    ...moves(earlier, rows, { notes, tags, strokes }, db),
    db.delete(lines).where(and(eq(lines.lessonId, lessonId), old)),
    db.update(lessons).set({ status: "ready" }).where(waitsOn(lessonId, runId)),
  ]);
  await deletePieces(env.AUDIO, lessonId, runId);
}
