import { and, count, eq, isNull } from "drizzle-orm";
import type { GuestInvite } from "../../shared/people";
import type { GuestRoom } from "../../shared/room";
import { liveLesson, requireTutor, type Lesson } from "../people/access";
import { randomToken, safeEqualText, sign } from "../crypto";
import type { Db } from "../db/client";
import { agendaItems, guests, lessons, turns, users } from "../db/schema";
import { conflict, notFound, Refused } from "../errors";
import * as rtk from "./realtime";
import { personName, type User } from "../people/users";

/** Enough for a class visit, and a bound on what a leaked link can do. */
const MAX_GUESTS = 8;

type Guest = typeof guests.$inferSelect;

/** Guests enter only while a room lesson runs, so its two people are already being recorded. */
export const isOpen = (lesson: Lesson) => lesson.status === "recording" && lesson.meetingId !== null;

/**
 * The code in an open lesson's guest link, made on first request. Racing
 * requests get the same code.
 */
export async function guestCode(db: Db, user: User, lessonId: string): Promise<string> {
  requireTutor(user);
  const lesson = await liveLesson(db, user, lessonId);
  if (!isOpen(lesson)) throw conflict("Guests can join only while the room is open");
  if (lesson.guestCode) return lesson.guestCode;
  await db
    .update(lessons)
    .set({ guestCode: randomToken(16) })
    .where(and(eq(lessons.id, lesson.id), isNull(lessons.guestCode)));
  const stored = await db
    .select({ code: lessons.guestCode })
    .from(lessons)
    .where(eq(lessons.id, lesson.id))
    .get();
  if (!stored?.code) throw conflict("The guest link could not be made");
  return stored.code;
}

async function invitedLesson(db: Db, code: string): Promise<Lesson> {
  const lesson = await db.select().from(lessons).where(eq(lessons.guestCode, code)).get();
  if (!lesson) throw notFound("This guest link does not work. Ask the tutor for a new one.");
  return lesson;
}

/** What a guest link says before its holder gives a name. */
export async function guestInvite(db: Db, code: string): Promise<GuestInvite> {
  const lesson = await invitedLesson(db, code);
  const tutor = await db.select({ name: users.name }).from(users).where(eq(users.id, lesson.tutorId)).get();
  return { tutorName: tutor?.name ?? "the tutor", open: isOpen(lesson) };
}

const passSignature = (env: Env, guestId: string) => sign(env.SESSION_SECRET, `guest.${guestId}`);

/** The guest a pass was signed for. A pass is worth nothing once the lesson ends. */
async function passHolder(env: Env, db: Db, pass: string): Promise<{ guest: Guest; lesson: Lesson } | null> {
  const [guestId = "", signature = ""] = pass.split(".");
  if (!safeEqualText(signature, await passSignature(env, guestId))) return null;
  const row = await db
    .select({ guest: guests, lesson: lessons })
    .from(guests)
    .innerJoin(lessons, eq(lessons.id, guests.lessonId))
    .where(eq(guests.id, guestId))
    .get();
  return row ?? null;
}

/** The guest and lesson of a pass, or a refusal that sends them back to the link. */
export async function requirePass(env: Env, db: Db, pass: string) {
  const holder = await passHolder(env, db, pass);
  if (!holder) throw new Refused("Open the guest link again to join", 401);
  return holder;
}

/**
 * Puts a person without an account in an open room. Joining is their agreement
 * to being recorded, given on the page that shows the notice. A pass from an
 * earlier entry keeps them one speaker after a reload.
 */
export async function joinAsGuest(
  env: Env,
  db: Db,
  code: string,
  rawName: string,
  pass: string | null,
): Promise<{ pass: string; authToken: string }> {
  const name = personName(rawName);
  const lesson = await invitedLesson(db, code);
  if (!isOpen(lesson) || !lesson.meetingId) throw conflict("This lesson has ended");
  const returning = pass ? await passHolder(env, db, pass) : null;
  let guestId: string;
  if (returning?.lesson.id === lesson.id) {
    guestId = returning.guest.id;
    await db.update(guests).set({ name }).where(eq(guests.id, guestId));
  } else {
    const joined = await db.select({ n: count() }).from(guests).where(eq(guests.lessonId, lesson.id)).get();
    if ((joined?.n ?? 0) >= MAX_GUESTS) throw conflict("This lesson has no room for another guest");
    guestId = crypto.randomUUID();
    await db.insert(guests).values({ id: guestId, lessonId: lesson.id, name, joinedAt: Date.now() });
  }
  const authToken = await rtk.addParticipant(env, lesson.meetingId, {
    userId: guestId,
    name,
    preset: "group_call_participant",
  });
  return { pass: `${guestId}.${await passSignature(env, guestId)}`, authToken };
}

/**
 * The question the pair is on. A drill's topic is a line from the student's own
 * review cards, so it stays between the pair.
 */
async function openQuestion(db: Db, lessonId: string): Promise<string | null> {
  const item = await db
    .select({ text: agendaItems.text })
    .from(turns)
    .innerJoin(agendaItems, eq(agendaItems.id, turns.agendaItemId))
    .where(and(eq(turns.lessonId, lessonId), isNull(turns.endedAt), isNull(agendaItems.cardId)))
    .get();
  return item?.text ?? null;
}

/** What a guest sees next to the call: the recording's state and the question being answered, and nothing the pair wrote. */
export async function guestRoom(env: Env, db: Db, pass: string): Promise<GuestRoom> {
  const { lesson } = await requirePass(env, db, pass);
  if (!isOpen(lesson)) return { open: false, recording: false, question: null };
  return {
    open: true,
    recording: lesson.recordingId !== null,
    question: await openQuestion(db, lesson.id),
  };
}

export async function lessonGuests(db: Db, lessonId: string): Promise<{ id: string; name: string }[]> {
  return db.select({ id: guests.id, name: guests.name }).from(guests).where(eq(guests.lessonId, lessonId));
}
