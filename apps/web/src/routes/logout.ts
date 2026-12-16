import type { APIHandler } from "filesystem-routing/api";
import { visitor } from "../server/context";
import { redirect } from "../server/http";
import { endedSession } from "../server/session";
import { revokeSessions } from "../server/users";

/** Signing out anywhere signs out every browser, so a copied cookie dies with it. */
export const POST: APIHandler = async () => {
  const { db, user } = await visitor();
  if (user) await revokeSessions(db, user.id);
  return redirect("/", 303, [endedSession()]);
};
