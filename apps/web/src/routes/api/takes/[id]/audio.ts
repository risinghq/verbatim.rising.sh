import type { APIHandler } from "filesystem-routing/api";
import { signedIn } from "../../../../server/people/context";
import { pathId } from "../../../../server/http";
import { serveTake } from "../../../../server/study/takes";

export const GET: APIHandler = async (event) => {
  const { db, bucket, user, request } = await signedIn();
  return serveTake(db, bucket, user, pathId(event), request);
};
