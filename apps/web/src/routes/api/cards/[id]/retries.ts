import type { APIHandler } from "filesystem-routing/api";
import { signedIn } from "../../../../server/context";
import { parseQuery, pathId, takeQuery } from "../../../../server/http";
import { checkRetry, MAX_RETRY_BYTES, saveRetry } from "../../../../server/retries";
import { declaredSize } from "../../../../server/storage";

export const POST: APIHandler = async (event) => {
  const { env, db, user, request } = await signedIn();
  const size = declaredSize(request, MAX_RETRY_BYTES, "retry");
  const { durationMs } = parseQuery(takeQuery, request);
  const card = await checkRetry(db, user, pathId(event), durationMs);
  const saved = await saveRetry(env, db, user, card, { request, size, durationMs });
  return Response.json(saved, { status: 201 });
};
