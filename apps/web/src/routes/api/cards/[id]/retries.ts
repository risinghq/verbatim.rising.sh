import type { APIHandler } from "filesystem-routing/api";
import { signedIn } from "../../../../server/people/context";
import { parseQuery, pathId, takeQuery } from "../../../../server/http";
import { checkRetry, saveRetry } from "../../../../server/study/retries";
import { declaredSize, MAX_TAKE_BYTES } from "../../../../server/storage";

export const POST: APIHandler = async (event) => {
  const { env, db, user, request } = await signedIn();
  const size = declaredSize(request, MAX_TAKE_BYTES, "retry");
  const { durationMs } = parseQuery(takeQuery, request);
  const card = await checkRetry(db, user, pathId(event), durationMs);
  const saved = await saveRetry(env, db, user, card, { request, size, durationMs });
  return Response.json(saved, { status: 201 });
};
