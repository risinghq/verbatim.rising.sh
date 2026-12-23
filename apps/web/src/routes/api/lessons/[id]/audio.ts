import type { APIHandler } from "filesystem-routing/api";
import { signedIn } from "../../../../server/people/context";
import { pathId } from "../../../../server/http";
import { serveLessonAudio } from "../../../../server/lesson/lessons";

export const GET: APIHandler = async (event) => {
  const { db, bucket, user, request } = await signedIn();
  return serveLessonAudio(db, bucket, user, pathId(event), request);
};
