import type { APIHandler } from "filesystem-routing/api";
import { signedIn } from "../../../../server/people/context";
import { pathId } from "../../../../server/http";
import { servePractice } from "../../../../server/study/practice";

export const GET: APIHandler = async (event) => {
  const { db, bucket, user, request } = await signedIn();
  return servePractice(db, bucket, user, pathId(event), request);
};
