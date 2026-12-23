"use server";
import { AGENDA_KINDS } from "../shared/agenda";
import { z } from "zod";
import * as agenda from "../server/lesson/agenda";
import { id, signedIn } from "../server/people/context";
import { parse } from "../server/http";
import * as worker from "../server/lesson/lessons";
import { removePractice as removeTake } from "../server/study/practice";
import { getReview } from "../server/review/review";
import { searchLessons } from "../server/review/search";
import { getTrends } from "../server/review/trends";

const title = z.string().nullable();
const agendaItem = z.object({
  kind: z.enum(AGENDA_KINDS),
  text: z.string(),
  body: z.string().nullable().optional(),
});
const agendaPatch = z.object({ text: z.string().optional(), body: z.string().nullable().optional() });

export async function lessons() {
  const { db, user } = await signedIn();
  return worker.listLessons(db, user);
}

export async function review(lessonId: string) {
  const { db, user } = await signedIn();
  return getReview(db, user, parse(id, lessonId));
}

export async function planLesson(name: string | null) {
  const { db, user } = await signedIn();
  return worker.planLesson(db, user, parse(title, name));
}

export async function renameLesson(lessonId: string, name: string | null) {
  const { db, user } = await signedIn();
  await worker.renameLesson(db, user, parse(id, lessonId), parse(title, name));
}

export async function removePlan(lessonId: string) {
  const { db, bucket, user } = await signedIn();
  await worker.removePlannedLesson(db, bucket, user, parse(id, lessonId));
}

export async function addAgendaItem(lessonId: string, item: z.input<typeof agendaItem>) {
  const { db, user } = await signedIn();
  return agenda.addAgendaItem(db, user, parse(id, lessonId), parse(agendaItem, item));
}

export async function editAgendaItem(itemId: string, patch: z.input<typeof agendaPatch>) {
  const { db, user } = await signedIn();
  await agenda.updateAgendaItem(db, user, parse(id, itemId), parse(agendaPatch, patch));
}

export async function removeAgendaItem(itemId: string) {
  const { db, bucket, user } = await signedIn();
  await agenda.removeAgendaItem(db, bucket, user, parse(id, itemId));
}

export async function removePractice(takeId: string) {
  const { db, bucket, user } = await signedIn();
  await removeTake(db, bucket, user, parse(id, takeId));
}

export async function search(query: string) {
  const { db, user } = await signedIn();
  return searchLessons(db, user, parse(z.string(), query));
}

export async function trends() {
  const { db, user } = await signedIn();
  return getTrends(db, user);
}
