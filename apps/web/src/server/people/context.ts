import { env } from "cloudflare:workers";
import { getRequestEvent } from "@solidjs/web";
import { z } from "zod";
import { connect } from "../db/client";
import { requireSession, sessionUser } from "./session";

/** An id a caller sends. Every argument of a server function comes from the network. */
export const id = z.string().min(1).max(64);

function currentRequest(): Request {
  const event = getRequestEvent();
  if (!event) throw new Error("The caller was read outside a request");
  return event.request;
}

/** Whoever sent the request, signed in or not. */
export async function visitor() {
  return { env, db: connect(env), user: await sessionUser(env, currentRequest()) };
}

/** The signed-in person who sent the request. Refused with 401 without the site's cookie. */
export async function signedIn() {
  const request = currentRequest();
  const user = await requireSession(env, request);
  return { env, db: connect(env), bucket: env.AUDIO, user, request };
}
