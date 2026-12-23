import type { APIHandler } from "filesystem-routing/api";
import { z } from "zod";
import { signedIn } from "../../../../server/people/context";
import { parseQuery, pathId, takeQuery } from "../../../../server/http";
import { checkPractice, savePractice } from "../../../../server/study/practice";
import { declaredSize, MAX_TAKE_BYTES } from "../../../../server/storage";

const query = takeQuery.extend({ part: z.coerce.number().int().min(0).optional() });

export const POST: APIHandler = async (event) => {
  const { env, db, user, request } = await signedIn();
  const size = declaredSize(request, MAX_TAKE_BYTES, "practice take");
  const { durationMs, part } = parseQuery(query, request);
  const target = await checkPractice(db, user, pathId(event), durationMs, part);
  const saved = await savePractice(env, db, user, target, { request, size, durationMs });
  return Response.json(saved, { status: 201 });
};
