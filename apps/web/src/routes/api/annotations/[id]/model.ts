import type { APIHandler } from "filesystem-routing/api";
import {
  checkModelTake,
  MAX_MODEL_BYTES,
  saveModelTake,
  serveModelTake,
} from "../../../../server/review/annotations";
import { signedIn } from "../../../../server/people/context";
import { parseQuery, pathId, takeQuery } from "../../../../server/http";
import { declaredSize } from "../../../../server/storage";

export const GET: APIHandler = async (event) => {
  const { db, bucket, user, request } = await signedIn();
  return serveModelTake(db, bucket, user, pathId(event), request);
};

export const PUT: APIHandler = async (event) => {
  const { db, bucket, user, request } = await signedIn();
  const size = declaredSize(request, MAX_MODEL_BYTES, "model recording");
  const { durationMs } = parseQuery(takeQuery, request);
  const annotation = await checkModelTake(db, user, pathId(event), durationMs);
  return Response.json(await saveModelTake(db, bucket, annotation, { request, size, durationMs }));
};
