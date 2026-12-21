"use server";
import { z } from "zod";
import { id, signedIn } from "../server/context";
import { parse } from "../server/http";
import * as meet from "../server/meet";
import * as rooms from "../server/rooms";
import * as turns from "../server/turns";

const meetUrl = z.string().trim().regex(meet.MEET_URL, "Paste the link of a Google Meet call");

/**
 * Starts the pair's lesson in a Google Meet call and sends the notes bot to it.
 * `acceptsNotice` is true when the person sent it from the room notice.
 */
export async function sendBot(url: string, acceptsNotice = false) {
  const { env, db, user, request } = await signedIn();
  return meet.sendBot(env, db, user, {
    origin: new URL(request.url).origin,
    meetUrl: parse(meetUrl, url),
    acceptsNotice: parse(z.boolean(), acceptsNotice),
  });
}

export async function openMeetCall() {
  const { db, user } = await signedIn();
  return meet.openMeetCall(db, user);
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
  return turns.sessionBoard(db, user, parse(id, lessonId));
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
  return turns.addBankQuestion(db, user, parse(id, lessonId), parse(id, questionId));
}

export async function addCard(lessonId: string, cardId: string) {
  const { db, user } = await signedIn();
  return turns.addCard(db, user, parse(id, lessonId), parse(id, cardId));
}
