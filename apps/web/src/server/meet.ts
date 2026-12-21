import { and, eq } from "drizzle-orm";
import type { LessonStatus } from "@verbatim/contract";
import type { Lesson } from "./access";
import { safeEqualText } from "./crypto";
import type { Db } from "./db/client";
import { lessons } from "./db/schema";
import { conflict, notFound, Refused } from "./errors";
import { openCall, startLesson } from "./lessons";
import { hearPiece, type Piece, type Speaker } from "./live";
import { closeOpenTurn } from "./turns";
import { agreeToRecording, findUser, type User } from "./users";

/** A Google Meet call link, in the one shape Meet gives out. */
export const MEET_URL = /^https:\/\/meet\.google\.com\/[a-z]{3}-[a-z]{4}-[a-z]{3}$/;

/**
 * Starts the pair's lesson in a Meet call and sends the notes bot to it. A
 * lesson already open in Meet keeps its lines and takes the new link, so
 * sending the bot again after it failed or left is safe.
 */
export async function sendBot(
  env: Env,
  db: Db,
  user: User,
  { origin, meetUrl, acceptsNotice }: { origin: string; meetUrl: string; acceptsNotice: boolean },
) {
  await agreeToRecording(db, user, acceptsNotice);
  const open = await openCall(db, user);
  if (open?.meetingId) throw conflict("A video room is open for this lesson. End it first.");
  const lessonId = open?.id ?? (await startLesson(db, user)).id;
  await db.update(lessons).set({ meetUrl }).where(eq(lessons.id, lessonId));
  await callBot(env, "POST", "calls", { lessonId, meetUrl, origin });
  return { lessonId };
}

/** The pair's lesson open in Google Meet, so either person lands on its board. */
export async function openMeetCall(db: Db, user: User) {
  const open = await openCall(db, user);
  return open?.meetUrl ? { lessonId: open.id, meetUrl: open.meetUrl } : null;
}

/** Ends a Meet lesson. Its live lines are its transcript, so it is ready at once. */
export async function endMeetLesson(env: Env, db: Db, lesson: Lesson): Promise<LessonStatus> {
  const ended = await db
    .update(lessons)
    .set({ endedAt: Date.now(), status: "ready" })
    .where(and(eq(lessons.id, lesson.id), eq(lessons.status, "recording")))
    .returning({ id: lessons.id });
  if (ended.length === 0) return lesson.status;
  await closeOpenTurn(db, lesson);
  // The bot leaves on its own once the call empties, so a failed call here only delays that.
  await callBot(env, "DELETE", `calls/${lesson.id}`).catch((cause: unknown) => console.error(cause));
  return "ready";
}

/**
 * The open Meet lesson a bot request is about. The bot holds the same secret
 * the Worker sends it with, and proves it with each request.
 */
export async function botLesson(env: Env, db: Db, request: Request, lessonId: string): Promise<Lesson> {
  const secret = env.BOT_SECRET;
  const sent = request.headers.get("authorization") ?? "";
  if (!secret || !safeEqualText(sent, `Bearer ${secret}`)) throw new Refused("Not the notes bot", 401);
  const lesson = await db.select().from(lessons).where(eq(lessons.id, lessonId)).get();
  if (!lesson) throw notFound("Lesson session not found");
  if (lesson.status !== "recording" || !lesson.meetUrl) throw conflict("The lesson's call has ended");
  return lesson;
}

/** Hears a piece of one person's audio in the call, named as Meet shows them. */
export async function saveBotPiece(
  env: Env,
  db: Db,
  lesson: Lesson,
  name: string,
  piece: Piece,
): Promise<{ lines: number }> {
  return hearPiece(env, db, lesson, await speakerOf(db, lesson, name), piece);
}

/**
 * The lesson's person a Meet name belongs to. Both names come from Google
 * accounts, so they usually match whole; a guest typed theirs, so a first
 * name that fits one person also counts. A name that fits nobody stays a label.
 */
async function speakerOf(db: Db, lesson: Lesson, name: string): Promise<Speaker> {
  const people = (await Promise.all([findUser(db, lesson.tutorId), findUser(db, lesson.studentId)])).filter(
    (person) => person !== undefined,
  );
  const wanted = fold(name);
  const whole = people.filter((person) => fold(person.name) === wanted);
  const first = people.filter((person) => firstWord(person.name) === firstWord(name));
  const match = whole.length === 1 ? whole[0] : first.length === 1 ? first[0] : undefined;
  return match ? { id: match.id, label: match.name } : { id: null, label: name };
}

const fold = (name: string) =>
  name.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();

const firstWord = (name: string) => fold(name).split(" ")[0] ?? "";

/** One call to the notes bot service. Unset or down, the bot cannot join. */
async function callBot(env: Env, method: string, path: string, body?: unknown): Promise<void> {
  if (!env.BOT_URL || !env.BOT_SECRET) throw new Refused("The notes bot is not set up on this server", 503);
  const response = await fetch(new URL(path, env.BOT_URL), {
    method,
    headers: { authorization: `Bearer ${env.BOT_SECRET}`, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  }).catch((cause: unknown) => {
    console.error(cause);
    return undefined;
  });
  if (!response || response.status >= 500) {
    throw new Refused("The notes bot is down. Try again in a minute.", 503);
  }
  if (!response.ok) throw new Error(`notes bot ${method} ${path}: ${response.status}`);
}
