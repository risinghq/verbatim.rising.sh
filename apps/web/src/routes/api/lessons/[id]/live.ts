import type { APIHandler } from "filesystem-routing/api";
import { signedIn } from "../../../../server/context";
import { pathId } from "../../../../server/http";
import { readPiece, saveLivePiece } from "../../../../server/live";

/** A piece of the sender's microphone in the room, heard into live lines. */
export const POST: APIHandler = async (event) => {
  const { env, db, user, request } = await signedIn();
  const saved = await saveLivePiece(env, db, user, pathId(event), await readPiece(request));
  return Response.json(saved, { status: 201 });
};
