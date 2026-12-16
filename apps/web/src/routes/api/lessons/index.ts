import type { APIHandler } from "filesystem-routing/api";
import { extensionUser } from "../../../server/context";
import { startLesson } from "../../../server/lessons";

export const POST: APIHandler = async () => {
  const { db, user } = await extensionUser();
  return Response.json(await startLesson(db, user), { status: 201 });
};
