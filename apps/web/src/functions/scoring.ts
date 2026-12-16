"use server";
import { ANNOTATION_TYPES } from "@verbatim/contract";
import { z } from "zod";
import { parse } from "../worker/http";
import * as scoring from "../worker/scoring";
import { id, signedIn } from "./context";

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
  return scoring.confirmSuggestion(db, user, parse(id, suggestionId), parse(confirmation, input));
}

export async function dismissSuggestion(suggestionId: string) {
  const { db, user } = await signedIn();
  await scoring.dismissSuggestion(db, user, parse(id, suggestionId));
}
