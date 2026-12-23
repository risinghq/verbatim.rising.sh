"use server";
import { respond } from "@solidjs/web";
import { ROLES } from "../shared/people";
import { z } from "zod";
import * as account from "../server/people/account";
import { signedIn, visitor } from "../server/people/context";
import { parse } from "../server/http";
import * as pairing from "../server/people/pairing";
import { endedSession } from "../server/people/session";
import { renameUser } from "../server/people/users";

const inviteCode = z.string().min(1).max(32);

/** The person looking at the site, or null when signed out: a visitor is not an error. */
export async function me() {
  const { db, user } = await visitor();
  return user ? pairing.viewer(db, user) : null;
}

export async function rename(name: string) {
  const { db, user } = await signedIn();
  await renameUser(db, user, parse(z.string(), name));
}

export async function setRole(role: (typeof ROLES)[number]) {
  const { db, user } = await signedIn();
  await pairing.setRole(db, user, parse(z.enum(ROLES), role));
}

export async function createInvite() {
  const { db, user } = await signedIn();
  return { code: await pairing.createInvite(db, user) };
}

export async function previewInvite(code: string) {
  const { db, user } = await signedIn();
  return pairing.previewInvite(db, user, parse(inviteCode, code));
}

export async function acceptInvite(code: string) {
  const { db, user } = await signedIn();
  await pairing.acceptInvite(db, user, parse(inviteCode, code));
}

export async function leavePartner() {
  const { db, bucket, user } = await signedIn();
  await pairing.leavePartner(db, bucket, user);
}

/** Deletes the account and signs this browser out. `confirm` is what the person typed. */
export async function deleteAccount(confirm: string) {
  const { db, bucket, user } = await signedIn();
  account.confirmDeletion(user, parse(z.string(), confirm));
  await account.deleteAccount(db, bucket, user);
  return respond(undefined, { headers: { "Set-Cookie": endedSession() } });
}
