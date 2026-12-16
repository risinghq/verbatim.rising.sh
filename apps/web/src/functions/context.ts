import { env } from "cloudflare:workers";
import { getRequestEvent } from "@solidjs/web";
import { z } from "zod";
import { connect } from "../worker/db/client";
import { requireSession } from "../worker/session";

/** An id a caller sends. Every argument of a server function comes from the network. */
export const id = z.string().min(1).max(64);

/** The signed-in person behind a server function call. Refused with 401 without the site's cookie. */
export async function signedIn() {
  const event = getRequestEvent();
  if (!event) throw new Error("A server function ran outside a request");
  const user = await requireSession(env, event.request);
  return { env, db: connect(env), bucket: env.AUDIO, user, request: event.request };
}
