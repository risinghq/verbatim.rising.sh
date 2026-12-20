"use server";
import { ANNOTATION_TYPES, type Grade } from "@verbatim/contract";
import { z } from "zod";
import * as annotations from "../server/annotations";
import * as cards from "../server/cards";
import { id, signedIn } from "../server/context";
import { parse } from "../server/http";
import * as retries from "../server/retries";

const type = z.enum(ANNOTATION_TYPES);
const note = z.object({
  lineId: id,
  type,
  note: z.string(),
  correction: z.string().nullable().optional(),
  syllables: z.string().nullable().optional(),
  charStart: z.number().int().nullable().optional(),
  charEnd: z.number().int().nullable().optional(),
});
const notePatch = z.object({
  type: type.optional(),
  note: z.string().optional(),
  correction: z.string().nullable().optional(),
  syllables: z.string().nullable().optional(),
});

export async function addNote(lessonId: string, input: z.input<typeof note>) {
  const { db, user } = await signedIn();
  return annotations.createAnnotation(db, user, parse(id, lessonId), parse(note, input));
}

export async function editNote(noteId: string, patch: z.input<typeof notePatch>) {
  const { db, user } = await signedIn();
  await annotations.updateAnnotation(db, user, parse(id, noteId), parse(notePatch, patch));
}

export async function removeNote(noteId: string) {
  const { db, bucket, user } = await signedIn();
  await annotations.removeAnnotation(db, bucket, user, parse(id, noteId));
}

export async function removeModelTake(noteId: string) {
  const { db, bucket, user } = await signedIn();
  await annotations.removeModelTake(db, bucket, user, parse(id, noteId));
}

/** The cards due now. */
export async function queue() {
  const { db, user } = await signedIn();
  return cards.reviewQueue(db, user);
}

/** Every card, or the cards of one lesson. */
export async function deck(lessonId?: string) {
  const { db, user } = await signedIn();
  return cards.listDeck(db, user, parse(id.optional(), lessonId));
}

export async function grade(cardId: string, value: Grade) {
  const { db, user } = await signedIn();
  const checked = parse(z.number().int().min(0).max(5), value) as Grade;
  return cards.gradeCard(db, user, parse(id, cardId), checked);
}

export async function resetCard(cardId: string) {
  const { db, user } = await signedIn();
  return cards.resetCard(db, user, parse(id, cardId));
}

export async function removeRetry(retryId: string) {
  const { db, bucket, user } = await signedIn();
  await retries.removeRetry(db, bucket, user, parse(id, retryId));
}
