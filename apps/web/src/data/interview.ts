"use server";
import { DIFFICULTIES, RUBRIC_DIMENSIONS, RUBRIC_RATINGS, TOPICS } from "../shared/interview";
import { z } from "zod";
import { id, signedIn } from "../server/people/context";
import { parse } from "../server/http";
import * as interview from "../server/review/interview";

const question = z.object({
  topic: z.enum(TOPICS),
  difficulty: z.enum(DIFFICULTIES),
  prompt: z.string(),
  tags: z.array(z.string()).optional(),
});
const segment = z.object({ questionId: id, startLineId: id, endLineId: id });
const rubricEntry = z.object({
  rating: z.enum(RUBRIC_RATINGS).optional(),
  note: z.string().max(2000).optional(),
});
const rubric = z.partialRecord(z.enum(RUBRIC_DIMENSIONS), rubricEntry);

const questionPatch = question.partial();
const segmentPatch = segment.partial();

export async function questions() {
  const { db, user } = await signedIn();
  return interview.listQuestions(db, user);
}

export async function addQuestion(input: z.input<typeof question>) {
  const { db, user } = await signedIn();
  return interview.createQuestion(db, user, parse(question, input));
}

export async function editQuestion(questionId: string, patch: z.input<typeof questionPatch>) {
  const { db, user } = await signedIn();
  await interview.updateQuestion(db, user, parse(id, questionId), parse(questionPatch, patch));
}

export async function removeQuestion(questionId: string) {
  const { db, user } = await signedIn();
  await interview.removeQuestion(db, user, parse(id, questionId));
}

export async function addSegment(lessonId: string, input: z.input<typeof segment>) {
  const { db, user } = await signedIn();
  return interview.createSegment(db, user, parse(id, lessonId), parse(segment, input));
}

export async function editSegment(segmentId: string, patch: z.input<typeof segmentPatch>) {
  const { db, user } = await signedIn();
  await interview.updateSegment(db, user, parse(id, segmentId), parse(segmentPatch, patch));
}

export async function removeSegment(segmentId: string) {
  const { db, user } = await signedIn();
  await interview.removeSegment(db, user, parse(id, segmentId));
}

export async function saveRubric(segmentId: string, input: z.input<typeof rubric>) {
  const { db, user } = await signedIn();
  await interview.saveRubric(db, user, parse(id, segmentId), parse(rubric, input));
}

export async function removeRubric(segmentId: string) {
  const { db, user } = await signedIn();
  await interview.removeRubric(db, user, parse(id, segmentId));
}
