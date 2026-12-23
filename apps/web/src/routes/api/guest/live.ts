import type { APIHandler } from "filesystem-routing/api";
import { visitor } from "../../../server/people/context";
import { readPiece, saveGuestPiece } from "../../../server/lesson/live";

/** A piece of a guest's microphone in the room. The pass that joining gave them says who speaks. */
export const POST: APIHandler = async (event) => {
  const { env, db } = await visitor();
  const pass = event.request.headers.get("X-Guest-Pass") ?? "";
  const saved = await saveGuestPiece(env, db, pass, await readPiece(event.request));
  return Response.json(saved, { status: 201 });
};
