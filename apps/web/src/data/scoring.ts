"use server";
import { ANNOTATION_TYPES } from "../shared/notes";
import { z } from "zod";
import { id, signedIn } from "../server/people/context";
import { parse } from "../server/http";
import * as scoring from "../server/review/scoring";
import * as suggestions from "../server/review/suggestions";

const confirmation = z.object({ note: z.string().optional(), type: z.enum(ANNOTATION_TYPES).optional() });

export async function startRun(lessonId: string) {
  const { env, db, user, request } = await signedIn();
  return scoring.startRun(env, db, user, parse(id, lessonId), new URL(request.url).origin);
}

export async function cancelRun(runId: string) {
  const { env, db, user } = await signedIn();
  return { status: await scoring.cancelRun(env, db, user, parse(id, runId)) };
}

export async function confirmSuggestion(suggestionId: string, input: z.input<typeof confirmation>) {
  const { db, user } = await signedIn();
  return suggestions.confirmSuggestion(db, user, parse(id, suggestionId), parse(confirmation, input));
}

export async function dismissSuggestion(suggestionId: string) {
  const { db, user } = await signedIn();
  await suggestions.dismissSuggestion(db, user, parse(id, suggestionId));
}
