import { env } from "cloudflare:workers";
import type { APIHandler } from "filesystem-routing/api";
import { botLesson } from "../../../../../server/lesson/bot";
import { connect } from "../../../../../server/db/client";
import { pathId } from "../../../../../server/http";
import { endLinkedLesson } from "../../../../../server/lesson/calls";

/** The notes bot left the call because it emptied or someone removed the bot. That ends the lesson. */
export const POST: APIHandler = async (event) => {
  const db = connect(env);
  const lesson = await botLesson(env, db, event.request, pathId(event));
  return Response.json({ status: await endLinkedLesson(env, db, lesson) });
};
