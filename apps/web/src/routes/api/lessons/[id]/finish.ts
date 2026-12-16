import type { APIHandler } from "filesystem-routing/api";
import { extensionUser } from "../../../../server/context";
import { pathId } from "../../../../server/http";
import { finishCapture } from "../../../../server/lessons";

export const POST: APIHandler = async (event) => {
  const { db, user } = await extensionUser();
  return Response.json({ status: await finishCapture(db, user, pathId(event)) });
};
