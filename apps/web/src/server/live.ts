import { and, desc, eq, gte, lt, sql } from "drizzle-orm";
import { z } from "zod";
import type { BoardLine } from "@verbatim/contract";
import { liveLesson, type Lesson } from "./access";
import { callApp } from "../lib/callLink";
import type { Db } from "./db/client";
import { lines } from "./db/schema";
import { Refused, Unavailable } from "./errors";
import { isOpen, requirePass } from "./guests";
import { parseQuery } from "./http";
import { declaredSize } from "./storage";
import { groupLines, hear, type Line } from "./transcribe";
import { findUser, type User } from "./users";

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
 * clock out of it. Live lines count from the lesson's start. When the room
 * ends, the transcript of its recording replaces them and moves their notes,
 * except the lines said before the speaker's track begins. A Zoom lesson has no
 * recording, so there they are the transcript.
 */
export async function saveLivePiece(
  env: Env,
  db: Db,
  user: User,
  lessonId: string,
  voice: Voice,
  piece: Piece,
): Promise<{ lines: number }> {
  const lesson = await liveLesson(db, user, lessonId);
  return hearPiece(env, db, lesson, await voiceOf(db, user, lesson, voice), piece);
}

/**
 * Whose voice a browser sends. In a room each person sends their own. In a
 * Zoom lesson the tutor's browser sends both: its microphone, and the
 * meeting's sound, which is the student.
 */
async function voiceOf(db: Db, user: User, lesson: Lesson, voice: Voice): Promise<Speaker> {
  const inZoom = lesson.status === "recording" && !!lesson.meetUrl && callApp(lesson.meetUrl) === "zoom";
  if (!inZoom) requireOpen(lesson);
  if (inZoom && lesson.tutorId !== user.id) {
    throw new Refused("The tutor's browser hears a Zoom lesson", 403);
  }
  if (voice === "own") return { id: user.id, label: user.name };
  const student = inZoom ? await findUser(db, lesson.studentId) : undefined;
  if (!student) throw new Refused("In the room, each person sends their own voice", 403);
  return { id: student.id, label: student.name };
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

const voiceQuery = z.object({ voice: z.enum(["own", "partner"]).default("own") });
export type Voice = z.infer<typeof voiceQuery>["voice"];

/** Whose voice the request says it carries. */
export const readVoice = (request: Request): Voice => parseQuery(voiceQuery, request).voice;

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
 * The lines the board shows: those said in the focus turn, or the last few when
 * no turn has started. A line is in the turn that holds its middle, since people
 * start to talk just before the click that starts a turn. Turns hold clock
 * times, and lines count from the lesson's start.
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
  const middle = sql<number>`(${lines.startMs} + ${lines.endMs}) / 2`;
  const window = [eq(lines.lessonId, lesson.id), gte(middle, from)];
  if (focus.endedAt !== null) window.push(lt(middle, focus.endedAt - lesson.startedAt));
  return db
    .select(columns)
    .from(lines)
    .where(and(...window))
    .orderBy(lines.startMs, lines.ord);
}
