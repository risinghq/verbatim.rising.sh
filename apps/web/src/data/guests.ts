"use server";
import { z } from "zod";
import { signedIn, visitor, id } from "../server/people/context";
import * as guests from "../server/lesson/guests";
import { parse } from "../server/http";

const secret = z.string().min(1).max(200);
const typedName = z.string().max(1000);

/** The code of the lesson's guest link, for its tutor. */
export async function guestCode(lessonId: string) {
  const { db, user } = await signedIn();
  return guests.guestCode(db, user, parse(id, lessonId));
}

export async function guestInvite(code: string) {
  const { db } = await visitor();
  return guests.guestInvite(db, parse(secret, code));
}

/** `pass` is the one an earlier entry returned, so a reload keeps one speaker. */
export async function joinAsGuest(code: string, name: string, pass: string | null) {
  const { env, db } = await visitor();
  return guests.joinAsGuest(
    env,
    db,
    parse(secret, code),
    parse(typedName, name),
    parse(secret.nullable(), pass),
  );
}

export async function guestRoom(pass: string) {
  const { env, db } = await visitor();
  return guests.guestRoom(env, db, parse(secret, pass));
}
