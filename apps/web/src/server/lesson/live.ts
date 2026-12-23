import { z } from "zod";
import { callApp } from "../../shared/callLink";
import { liveLesson, type Lesson } from "../people/access";
import type { Db } from "../db/client";
import { lines } from "../db/schema";
import { Refused, Unavailable } from "../errors";
import { isOpen, requirePass } from "./guests";
import { parseQuery } from "../http";
import { declaredSize } from "../storage";
import { groupLines, lineText } from "../transcript/transcript";
import { findUser, type User } from "../people/users";
import { hear, type Word } from "../transcript/whisper";

/** About a minute of Opus at 48 kbps. A browser sends a piece every few seconds. */
const MAX_LIVE_BYTES = 1_000_000;
/**
 * A live line's order is its start, so two people's lines interleave by time.
 * Two lines can start in the same millisecond, so a taken order moves on.
 */
const ORDER_TRIES = 5;

/** A few seconds of one person's voice. Its age keeps the browser's clock out of the lesson's times. */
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
type Voice = z.infer<typeof voiceQuery>["voice"];

/** Whose voice the request says it carries. */
export const readVoice = (request: Request): Voice => parseQuery(voiceQuery, request).voice;

/** Who said a piece: a person of the lesson, or a name only the call knows. */
export type Speaker = { id: string | null; label: string };

function requireOpen(lesson: Lesson): void {
  if (!isOpen(lesson)) throw new Refused("Live lines are heard only while the room is open", 409);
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

/** Hears a piece a member's browser sent. */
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

/** Hears a piece of a guest, whose pass names the lesson and the speaker. */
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
  for (const line of groupLines(words)) {
    if (await insertLine(db, lesson, speaker, line)) saved += 1;
  }
  return { lines: saved };
}

async function insertLine(db: Db, lesson: Lesson, speaker: Speaker, words: Word[]): Promise<boolean> {
  const line = lineText(words);
  for (let ord = line.startMs; ord < line.startMs + ORDER_TRIES; ord += 1) {
    const inserted = await db
      .insert(lines)
      .values({
        id: `live-${crypto.randomUUID()}`,
        lessonId: lesson.id,
        speakerId: speaker.id,
        speakerLabel: speaker.label,
        ...line,
        ord,
      })
      .onConflictDoNothing()
      .returning({ id: lines.id });
    if (inserted.length > 0) return true;
  }
  return false;
}
