"use server";
import { z } from "zod";
import { id, signedIn } from "../server/context";
import { parse } from "../server/http";
import * as rooms from "../server/rooms";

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
