import type { APIHandler } from "filesystem-routing/api";
import { z } from "zod";
import { extensionUser, signedIn } from "../../../../server/context";
import { parseQuery, pathId } from "../../../../server/http";
import { attachAudio, MAX_LESSON_BYTES, serveLessonAudio } from "../../../../server/lessons";
import { declaredSize } from "../../../../server/storage";

const query = z.object({
  durationMs: z.coerce.number().int().nonnegative(),
  offsetMs: z.coerce.number().int().default(0),
});

/** The site plays the recording. */
export const GET: APIHandler = async (event) => {
  const { db, bucket, user, request } = await signedIn();
  return serveLessonAudio(db, bucket, user, pathId(event), request);
};

/** The extension uploads it. */
export const PUT: APIHandler = async (event) => {
  const { db, bucket, jobs, user, request } = await extensionUser();
  const size = declaredSize(request, MAX_LESSON_BYTES, "recording");
  const { durationMs, offsetMs } = parseQuery(query, request);
  const status = await attachAudio(db, bucket, jobs, user, pathId(event), {
    request,
    size,
    durationMs,
    offsetMs,
  });
  return Response.json({ status });
};
