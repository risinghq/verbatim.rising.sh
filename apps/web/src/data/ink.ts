"use server";
import { ANNOTATION_TYPES } from "../shared/notes";
import { z } from "zod";
import { id, signedIn } from "../server/people/context";
import { parse } from "../server/http";
import * as ink from "../server/review/ink";

const stroke = z.object({
  lineId: id,
  charStart: z.number().int(),
  charEnd: z.number().int(),
  type: z.enum(ANNOTATION_TYPES),
  points: z.array(z.tuple([z.number(), z.number(), z.number()])),
});

export async function addStroke(lessonId: string, input: z.input<typeof stroke>) {
  const { db, user } = await signedIn();
  return ink.addStroke(db, user, parse(id, lessonId), parse(stroke, input));
}

export async function removeStroke(strokeId: string) {
  const { db, user } = await signedIn();
  await ink.removeStroke(db, user, parse(id, strokeId));
}
