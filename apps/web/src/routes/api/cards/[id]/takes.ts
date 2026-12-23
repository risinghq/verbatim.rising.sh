import type { APIHandler } from "filesystem-routing/api";
import { signedIn } from "../../../../server/people/context";
import { parseQuery, pathId, takeQuery } from "../../../../server/http";
import { checkCardTake, saveTake } from "../../../../server/study/takes";
import { declaredSize, MAX_TAKE_BYTES } from "../../../../server/storage";

export const POST: APIHandler = async (event) => {
  const { env, db, user, request } = await signedIn();
  const size = declaredSize(request, MAX_TAKE_BYTES, "take");
  const { durationMs } = parseQuery(takeQuery, request);
  const target = await checkCardTake(db, user, pathId(event), durationMs);
  const saved = await saveTake(env, db, user, target, { request, size, durationMs });
  return Response.json(saved, { status: 201 });
};
