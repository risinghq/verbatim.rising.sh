import type { APIHandler } from "filesystem-routing/api";
import { signedIn } from "../../../../server/context";
import { pathId } from "../../../../server/http";
import { serveLessonAudio } from "../../../../server/lessons";

export const GET: APIHandler = async (event) => {
  const { db, bucket, user, request } = await signedIn();
  return serveLessonAudio(db, bucket, user, pathId(event), request);
};
