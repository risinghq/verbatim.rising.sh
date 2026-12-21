import type { APIHandler } from "filesystem-routing/api";
import { z } from "zod";
import { signedIn } from "../../../../server/context";
import { parseQuery, pathId } from "../../../../server/http";
import { MAX_LIVE_BYTES, saveLivePiece } from "../../../../server/live";
import { declaredSize } from "../../../../server/storage";

/** How long before the request the piece started: a minute at most, since a piece is cut at 20 seconds. */
const query = z.object({ agoMs: z.coerce.number().int().min(0).max(60_000) });

/** A piece of the sender's microphone in the room, heard into live lines. */
export const POST: APIHandler = async (event) => {
  const { env, db, user, request } = await signedIn();
  declaredSize(request, MAX_LIVE_BYTES, "audio piece");
  const { agoMs } = parseQuery(query, request);
  const file = new Uint8Array(await request.arrayBuffer());
  const saved = await saveLivePiece(env, db, user, pathId(event), { file, agoMs });
  return Response.json(saved, { status: 201 });
};
