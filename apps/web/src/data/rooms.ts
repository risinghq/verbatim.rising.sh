"use server";
import { id, signedIn } from "../server/context";
import { parse } from "../server/http";
import * as rooms from "../server/rooms";

export async function enterRoom() {
  const { env, db, user } = await signedIn();
  return rooms.enterRoom(env, db, user);
}

export async function startRoomRecording(lessonId: string) {
  const { env, db, user } = await signedIn();
  await rooms.startRoomRecording(env, db, user, parse(id, lessonId));
}

export async function endRoom(lessonId: string) {
  const { env, db, user } = await signedIn();
  return rooms.endRoom(env, db, user, parse(id, lessonId));
}
