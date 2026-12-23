import type { APIHandler } from "filesystem-routing/api";
import { signedIn } from "../../../../server/people/context";
import { pathId } from "../../../../server/http";
import { readPiece, readVoice, saveLivePiece } from "../../../../server/lesson/live";

/** A piece of one person's voice in the open lesson, heard into live lines. */
export const POST: APIHandler = async (event) => {
  const { env, db, user, request } = await signedIn();
  const voice = readVoice(request);
  const saved = await saveLivePiece(env, db, user, pathId(event), voice, await readPiece(request));
  return Response.json(saved, { status: 201 });
};
