import type { APIHandler } from "filesystem-routing/api";
import { signedIn } from "../../../../server/context";
import { pathId } from "../../../../server/http";
import { serveRetry } from "../../../../server/retries";

export const GET: APIHandler = async (event) => {
  const { db, bucket, user, request } = await signedIn();
  return serveRetry(db, bucket, user, pathId(event), request);
};
