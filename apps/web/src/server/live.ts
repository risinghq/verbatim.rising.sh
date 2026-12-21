import { and, desc, eq, gte, lt } from "drizzle-orm";
import { z } from "zod";
import type { BoardLine } from "@verbatim/contract";
import { liveLesson, type Lesson } from "./access";
import type { Db } from "./db/client";
import { lines } from "./db/schema";
import { Refused, Unavailable } from "./errors";
import { isOpen, requirePass } from "./guests";
import { parseQuery } from "./http";
import { declaredSize } from "./storage";
import { groupLines, hear, type Line } from "./transcribe";
import type { User } from "./users";

/** About a minute of Opus at 48 kbps. A browser sends a piece every few seconds. */
const MAX_LIVE_BYTES = 1_000_000;
/** Before the first turn, the board shows the last few lines said. */
const RECENT_LINES = 6;
/**
 * A live line's order is its start, so two people's lines interleave by time.
 * Two lines can start in the same millisecond, so a taken order moves on.
 */
const ORDER_TRIES = 5;

/**
 * Transcribes a piece of one person's microphone during the room and adds its
 * lines. The piece started agoMs before the request, which keeps the browser's
 * clock out of it. Live lines count from the lesson's start. The transcript of
 * the room's recording replaces them when the room ends, and moves their notes.
 */
export async function saveLivePiece(
  env: Env,
  db: Db,
  user: User,
  lessonId: string,
  piece: Piece,
): Promise<{ lines: number }> {
  const lesson = await liveLesson(db, user, lessonId);
  requireOpen(lesson);
  return hearPiece(env, db, lesson, { id: user.id, label: user.name }, piece);
}

/** The same for a guest, whose pass names the lesson and the speaker. */
export async function saveGuestPiece(
  env: Env,
  db: Db,
  pass: string,
  piece: Piece,
): Promise<{ lines: number }> {
  const { guest, lesson } = await requirePass(env, db, pass);
  requireOpen(lesson);
  return hearPiece(env, db, lesson, { id: guest.id, label: guest.name }, piece);
}

function requireOpen(lesson: Lesson): void {
  if (!isOpen(lesson)) throw new Refused("Live lines are heard only while the room is open", 409);
}

export type Piece = { file: Uint8Array; agoMs: number };

/** How long before the request the piece started: a minute at most, since a piece is cut at 20 seconds. */
const pieceQuery = z.object({ agoMs: z.coerce.number().int().min(0).max(60_000) });

/** The piece a request carries. Its size is checked before the body is read. */
export async function readPiece(request: Request): Promise<Piece> {
  declaredSize(request, MAX_LIVE_BYTES, "audio piece");
  const { agoMs } = parseQuery(pieceQuery, request);
  return { file: new Uint8Array(await request.arrayBuffer()), agoMs };
}

/** Who said a piece: a person of the lesson, or a name only the call knows. */
export type Speaker = { id: string | null; label: string };

/** Hears one speaker's piece of an open lesson into lines. */
export async function hearPiece(
  env: Env,
  db: Db,
  lesson: Lesson,
  speaker: Speaker,
  piece: Piece,
): Promise<{ lines: number }> {
  const startMs = Math.max(0, Date.now() - piece.agoMs - lesson.startedAt);
  const words = await hear(env, piece.file, startMs).catch((cause: unknown) => {
    if (cause instanceof Unavailable) throw new Refused(cause.message, 503);
    throw cause;
  });
  let saved = 0;
  for (const line of groupLines(speaker.id, words)) {
    if (await insertLine(db, lesson, speaker, line)) saved += 1;
  }
  return { lines: saved };
}

async function insertLine(db: Db, lesson: Lesson, speaker: Speaker, line: Line): Promise<boolean> {
  const startMs = line.words[0]!.startMs;
  for (let ord = startMs; ord < startMs + ORDER_TRIES; ord += 1) {
    const inserted = await db
      .insert(lines)
      .values({
        id: `live-${crypto.randomUUID()}`,
        lessonId: lesson.id,
        speakerId: speaker.id,
        speakerLabel: speaker.label,
        text: line.words.map((word) => word.text).join(" "),
        startMs,
        endMs: line.words.at(-1)!.endMs,
        ord,
      })
      .onConflictDoNothing()
      .returning({ id: lines.id });
    if (inserted.length > 0) return true;
  }
  return false;
}

/**
 * The lines the board shows: those said in the focus turn, from its start to
 * its end, or the last few when no turn has started. Turns hold clock times,
 * and lines count from the lesson's start.
 */
export async function boardLines(
  db: Db,
  lesson: Lesson,
  focus: { startedAt: number; endedAt: number | null } | undefined,
): Promise<BoardLine[]> {
  const columns = {
    id: lines.id,
    speakerId: lines.speakerId,
    speakerLabel: lines.speakerLabel,
    text: lines.text,
    startMs: lines.startMs,
  };
  if (!focus) {
    const recent = await db
      .select(columns)
      .from(lines)
      .where(eq(lines.lessonId, lesson.id))
      .orderBy(desc(lines.startMs))
      .limit(RECENT_LINES);
    return recent.toReversed();
  }
  const from = focus.startedAt - lesson.startedAt;
  const window = [eq(lines.lessonId, lesson.id), gte(lines.startMs, from)];
  if (focus.endedAt !== null) window.push(lt(lines.startMs, focus.endedAt - lesson.startedAt));
  return db
    .select(columns)
    .from(lines)
    .where(and(...window))
    .orderBy(lines.startMs, lines.ord);
}
