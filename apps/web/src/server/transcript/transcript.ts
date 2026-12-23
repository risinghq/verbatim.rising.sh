import { and, eq, inArray, notLike, or, sql } from "drizzle-orm";
import { align, words as textWords } from "../../lib/align";
import type { Lesson } from "../people/access";
import { batch, type Db, isNullViolation, type Statement } from "../db/client";
import { annotations, inkStrokes, lessons, lessonTracks, lines, segments, users } from "../db/schema";
import { lessonGuests } from "../lesson/guests";
import { moveLine, moveNote, moveWords, type Span } from "./reanchor";
import type { Word } from "./whisper";

const PAUSE_MS = 1200;
const SENTENCE_MIN_MS = 1500;
const CLAUSE_MAX_MS = 12_000;
const LINE_MAX_MS = 15_000;
/** How far apart the live line and the recording may time the same words. */
const LIVE_DRIFT_MS = 2000;
/** A multi-row insert stays under D1's 100 bound parameters: 8 columns × 12 rows. */
const ROWS_PER_INSERT = 12;
/** How often the swap reads the marks again when someone adds one meanwhile. */
const SWAP_TRIES = 5;

/** The words heard in one piece of a speaker's track. */
export type Heard = { speakerId: string | null; words: Word[] };
type TrackStart = { speakerId: string | null; offsetMs: number };
type LineRow = typeof lines.$inferSelect;
type LineText = Pick<LineRow, "speakerId" | "speakerLabel" | "text" | "startMs" | "endMs">;

/**
 * Groups one speaker's words, in time order, into transcript lines. A line
 * ends at a pause, a sentence end, or a clause end once it runs long.
 */
export function groupLines(words: Word[]): Word[][] {
  const grouped: Word[][] = [];
  let current: Word[] | null = null;
  for (const word of words) {
    const last = current?.at(-1);
    if (!current || !last || word.startMs - last.endMs > PAUSE_MS) {
      current = [];
      grouped.push(current);
    }
    current.push(word);
    const span = word.endMs - current[0]!.startMs;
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

/** The text and times a line of words is stored with. */
export const lineText = (words: Word[]) => ({
  text: words.map((word) => word.text).join(" "),
  startMs: words[0]!.startMs,
  endMs: words.at(-1)!.endMs,
});

const wordsOf = (parts: Heard[], speakerId: string | null): Word[] =>
  parts
    .filter((part) => part.speakerId === speakerId)
    .flatMap((part) => part.words)
    .toSorted((a, b) => a.startMs - b.startMs);

/** The lines of every track. Speakers are grouped apart, so two people talking at once make two lines. */
function recordedLines(parts: Heard[], names: Map<string, string>): LineText[] {
  const speakers = [...new Set(parts.map((part) => part.speakerId))];
  return speakers.flatMap((speakerId) =>
    groupLines(wordsOf(parts, speakerId)).map((words) => ({
      speakerId,
      speakerLabel: speakerId === null ? null : (names.get(speakerId) ?? null),
      ...lineText(words),
    })),
  );
}

const keys = (text: string) => textWords(text).map((word) => word.key);

/**
 * The part of a live line that no recording holds: null, the whole line, or its
 * first words when its speaker's track began while they spoke. A track's offset
 * can be a second late, so a line just before it counts as recorded too when most
 * of its words are heard near its time.
 */
function unrecordedPart(line: LineText, tracks: TrackStart[], parts: Heard[]): LineText | null {
  const beganBy = (ms: number) =>
    tracks.some((track) => track.speakerId === line.speakerId && track.offsetMs <= ms);
  if (beganBy(line.startMs)) return null;
  const near = wordsOf(parts, line.speakerId).filter(
    (word) => word.endMs >= line.startMs - LIVE_DRIFT_MS && word.startMs <= line.endMs + LIVE_DRIFT_MS,
  );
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
 * Fails its batch when the lesson has a mark that is not in `seen`, by setting
 * the status, which cannot be null, to null. Nothing else in a batch can stop it.
 */
function refuseUnseen(db: Db, lessonId: string, seen: { id: string }[]) {
  const ids = JSON.stringify(seen.map((mark) => mark.id));
  const unseen = [annotations, inkStrokes, segments].map(
    (marks) => sql`exists (
      select 1 from ${marks}
      where ${marks.lessonId} = ${lessonId} and ${marks.id} not in (select value from json_each(${ids}))
    )`,
  );
  return db
    .update(lessons)
    .set({ status: sql`null` })
    .where(and(eq(lessons.id, lessonId), or(...unseen)));
}

/**
 * The updates that put each note, answer tag and ink stroke on the new line
 * that holds its words. A stroke whose words are gone goes with its old line.
 * A mark added after this read fails the batch, or it would go with its line too.
 */
async function markMoves(db: Db, lessonId: string, old: Span[], next: Span[]) {
  const [notes, tags, strokes] = await Promise.all([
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
  ]);
  const byId = new Map(old.map((line) => [line.id, line]));
  const updates: Statement[] = [refuseUnseen(db, lessonId, [...notes, ...tags, ...strokes])];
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

async function speakerNames(db: Db, lesson: Lesson): Promise<Map<string, string>> {
  const [members, guests] = await Promise.all([
    db
      .select({ id: users.id, name: users.name })
      .from(users)
      .where(inArray(users.id, [lesson.tutorId, lesson.studentId])),
    lessonGuests(db, lesson.id),
  ]);
  return new Map([...members, ...guests].map((person) => [person.id, person.name]));
}

/**
 * Replaces the lesson's lines with what its tracks hold, in one batch that
 * ends with `finish`. Words said before their speaker's track began are in no
 * recording, so they come from the live lines. Ids come from the run, so two
 * pieces that finish together write the same rows once.
 */
export async function replaceLines(
  db: Db,
  lesson: Lesson,
  runId: string,
  parts: Heard[],
  finish: Statement,
): Promise<void> {
  const prefix = `${runId}-`;
  const fromBefore = and(eq(lines.lessonId, lesson.id), notLike(lines.id, `${prefix}%`));
  const [before, tracks, names] = await Promise.all([
    db.select().from(lines).where(fromBefore),
    db
      .select({ speakerId: lessonTracks.speakerId, offsetMs: lessonTracks.offsetMs })
      .from(lessonTracks)
      .where(eq(lessonTracks.lessonId, lesson.id)),
    speakerNames(db, lesson),
  ]);

  // A lesson with no tracks on record has nothing to say what they missed.
  const unrecorded =
    tracks.length > 0 ? before.flatMap((line) => unrecordedPart(line, tracks, parts) ?? []) : [];
  const rows = [...unrecorded, ...recordedLines(parts, names)]
    .toSorted((a, b) => a.startMs - b.startMs)
    .map(({ speakerId, speakerLabel, text, startMs, endMs }, ord) => ({
      id: `${prefix}${ord}`,
      lessonId: lesson.id,
      ord,
      speakerId,
      speakerLabel,
      text,
      startMs,
      endMs,
    }));
  const inserts: Statement[] = [];
  for (let i = 0; i < rows.length; i += ROWS_PER_INSERT) {
    inserts.push(
      db
        .insert(lines)
        .values(rows.slice(i, i + ROWS_PER_INSERT))
        .onConflictDoNothing(),
    );
  }

  const swap = async () =>
    batch(db, [
      // An order is unique in a lesson, so the old lines step aside for the new ones.
      db
        .update(lines)
        .set({ ord: sql`-${lines.ord} - 1` })
        .where(fromBefore),
      ...inserts,
      // Deleting a line deletes its notes, cards and strokes, so they move first.
      ...(await markMoves(db, lesson.id, before, rows)),
      db.delete(lines).where(fromBefore),
      finish,
    ]);
  for (let tries = 1; ; tries += 1) {
    try {
      await swap();
      return;
    } catch (error) {
      if (!isNullViolation(error) || tries === SWAP_TRIES) throw error;
    }
  }
}
