import { env } from "cloudflare:workers";
import type { APIHandler } from "filesystem-routing/api";
import { z } from "zod";
import { connect } from "../../../../../server/db/client";
import { parseQuery, pathId } from "../../../../../server/http";
import { readPiece } from "../../../../../server/lesson/live";
import { botLesson, saveBotPiece } from "../../../../../server/lesson/bot";

/** The speaker as Meet names them. */
const query = z.object({ speaker: z.string().trim().min(1).max(100) });

/** A piece of one person's audio in a Meet call, sent by the notes bot. */
export const POST: APIHandler = async (event) => {
  const db = connect(env);
  const lesson = await botLesson(env, db, event.request, pathId(event));
  const { speaker } = parseQuery(query, event.request);
  const saved = await saveBotPiece(env, db, lesson, speaker, await readPiece(event.request));
  return Response.json(saved, { status: 201 });
};
