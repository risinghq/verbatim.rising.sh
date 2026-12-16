"use server";
import { respond } from "@solidjs/web";
import { ROLES } from "@verbatim/contract";
import { z } from "zod";
import * as account from "../server/account";
import * as apiTokens from "../server/api-tokens";
import { id, signedIn, visitor } from "../server/context";
import { notFound } from "../server/errors";
import { parse } from "../server/http";
import * as pairing from "../server/pairing";
import { endedSession } from "../server/session";
import { renameUser } from "../server/users";

const inviteCode = z.string().min(1).max(32);
const tokenName = z.string().trim().min(1).max(80);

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

export async function setConsent(consent: "yes" | "no") {
  const { db, user } = await signedIn();
  await pairing.setRecordingConsent(db, user, parse(z.enum(["yes", "no"]), consent));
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

export async function tokens() {
  const { db, user } = await signedIn();
  return apiTokens.listTokens(db, user.id);
}

export async function issueToken(name: string) {
  const { db, user } = await signedIn();
  return apiTokens.issueToken(db, user.id, parse(tokenName, name));
}

export async function revokeToken(tokenId: string) {
  const { db, user } = await signedIn();
  if (!(await apiTokens.revokeToken(db, user.id, parse(id, tokenId)))) throw notFound("not found");
}
