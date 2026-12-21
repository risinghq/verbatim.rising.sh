import { env } from "cloudflare:workers";
import type { APIHandler } from "filesystem-routing/api";
import { z } from "zod";
import { connect } from "../../../../../server/db/client";
import { parseQuery, pathId } from "../../../../../server/http";
import { MAX_LIVE_BYTES } from "../../../../../server/live";
import { botLesson, saveBotPiece } from "../../../../../server/meet";
import { declaredSize } from "../../../../../server/storage";

/** The speaker as Meet names them, and how long before the request the piece started. */
const query = z.object({
  speaker: z.string().trim().min(1).max(100),
  agoMs: z.coerce.number().int().min(0).max(60_000),
});

/** A piece of one person's audio in a Meet call, sent by the notes bot. */
export const POST: APIHandler = async (event) => {
  const db = connect(env);
  const lesson = await botLesson(env, db, event.request, pathId(event));
  declaredSize(event.request, MAX_LIVE_BYTES, "audio piece");
  const { speaker, agoMs } = parseQuery(query, event.request);
  const file = new Uint8Array(await event.request.arrayBuffer());
  const saved = await saveBotPiece(env, db, lesson, speaker, { file, agoMs });
  return Response.json(saved, { status: 201 });
};
