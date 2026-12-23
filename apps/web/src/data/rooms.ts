"use server";
import { z } from "zod";
import { callApp } from "../shared/callLink";
import * as agenda from "../server/lesson/agenda";
import { sessionBoard as readBoard } from "../server/lesson/board";
import * as calls from "../server/lesson/calls";
import { id, signedIn } from "../server/people/context";
import { parse } from "../server/http";
import * as rooms from "../server/lesson/rooms";
import * as turns from "../server/lesson/turns";

const callUrl = z
  .string()
  .trim()
  .refine((url) => callApp(url) !== undefined, "Paste the link of a Google Meet or Zoom call");

/**
 * Starts the pair's lesson in a Google Meet or Zoom call. `acceptsNotice` is
 * true when the person started it from the room notice.
 */
export async function startCall(url: string, acceptsNotice = false) {
  const { env, db, user, request } = await signedIn();
  return calls.startCall(env, db, user, {
    origin: new URL(request.url).origin,
    callUrl: parse(callUrl, url),
    acceptsNotice: parse(z.boolean(), acceptsNotice),
  });
}

export async function openLinkedCall() {
  const { db, user } = await signedIn();
  return calls.openLinkedCall(db, user);
}

/** `acceptsNotice` is true when the person entered from the room notice. */
export async function enterRoom(acceptsNotice = false) {
  const { env, db, user } = await signedIn();
  return rooms.enterRoom(env, db, user, parse(z.boolean(), acceptsNotice));
}

export async function startRoomRecording(lessonId: string) {
  const { env, db, user } = await signedIn();
  await rooms.startRoomRecording(env, db, user, parse(id, lessonId));
}

export async function endRoom(lessonId: string) {
  const { env, db, user } = await signedIn();
  return rooms.endRoom(env, db, user, parse(id, lessonId));
}

export async function sessionBoard(lessonId: string) {
  const { db, user } = await signedIn();
  return readBoard(db, user, parse(id, lessonId));
}

export async function startTurn(lessonId: string, agendaItemId: string) {
  const { db, user } = await signedIn();
  await turns.startTurn(db, user, parse(id, lessonId), parse(id, agendaItemId));
}

export async function endTurn(lessonId: string) {
  const { db, user } = await signedIn();
  await turns.endTurn(db, user, parse(id, lessonId));
}

export async function addBankQuestion(lessonId: string, questionId: string) {
  const { db, user } = await signedIn();
  return agenda.addBankQuestion(db, user, parse(id, lessonId), parse(id, questionId));
}

export async function addCard(lessonId: string, cardId: string) {
  const { db, user } = await signedIn();
  return agenda.addCard(db, user, parse(id, lessonId), parse(id, cardId));
}
