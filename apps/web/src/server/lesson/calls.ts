import { and, eq } from "drizzle-orm";
import type { LessonStatus } from "../../shared/lesson";
import { callApp } from "../../shared/callLink";
import type { Lesson } from "../people/access";
import { callBot, dismissBot } from "./bot";
import type { Db } from "../db/client";
import { lessons } from "../db/schema";
import { conflict } from "../errors";
import { openCall, startLesson } from "./lessons";
import { closeOpenTurn } from "./turns";
import { agreeToRecording, type User } from "../people/users";

/**
 * Starts the pair's lesson in a Meet or Zoom call. A lesson already open in a
 * call keeps its lines and takes the new link, so starting again is safe.
 */
export async function startCall(
  env: Env,
  db: Db,
  user: User,
  { origin, callUrl, acceptsNotice }: { origin: string; callUrl: string; acceptsNotice: boolean },
) {
  await agreeToRecording(db, user, acceptsNotice);
  const open = await openCall(db, user);
  if (open?.meetingId) throw conflict("A video room is open for this lesson. End it first.");
  const lessonId = open?.id ?? (await startLesson(db, user)).id;
  await db.update(lessons).set({ meetUrl: callUrl }).where(eq(lessons.id, lessonId));
  if (callApp(callUrl) === "meet") {
    await callBot(env, "POST", "calls", { lessonId, meetUrl: callUrl, origin });
  } else if (open?.meetUrl && callApp(open.meetUrl) === "meet") {
    await dismissBot(env, lessonId);
  }
  return { lessonId };
}

/** The pair's lesson open in Meet or Zoom, so either person lands on its board. */
export async function openLinkedCall(db: Db, user: User) {
  const open = await openCall(db, user);
  const app = open?.meetUrl ? callApp(open.meetUrl) : undefined;
  return open?.meetUrl && app ? { lessonId: open.id, url: open.meetUrl, app } : null;
}

/** Ends a Meet or Zoom lesson. Its live lines are its transcript, so it is ready at once. */
export async function endLinkedLesson(env: Env, db: Db, lesson: Lesson): Promise<LessonStatus> {
  const ended = await db
    .update(lessons)
    .set({ endedAt: Date.now(), status: "ready" })
    .where(and(eq(lessons.id, lesson.id), eq(lessons.status, "recording")))
    .returning({ id: lessons.id });
  if (ended.length === 0) return lesson.status;
  await closeOpenTurn(db, lesson);
  if (lesson.meetUrl && callApp(lesson.meetUrl) === "meet") await dismissBot(env, lesson.id);
  return "ready";
}
