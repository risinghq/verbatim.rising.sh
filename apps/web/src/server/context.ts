import { env } from "cloudflare:workers";
import { getRequestEvent } from "@solidjs/web";
import { z } from "zod";
import { tokenUser } from "./api-tokens";
import { connect } from "./db/client";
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
  return { db: connect(env), user: await sessionUser(env, currentRequest()) };
}

/** The signed-in person who sent the request. Refused with 401 without the site's cookie. */
export async function signedIn() {
  const request = currentRequest();
  const user = await requireSession(env, request);
  return { env, db: connect(env), bucket: env.AUDIO, user, request };
}

/**
 * The person whose browser extension sent the request. It takes the bearer
 * token and not the site's cookie. Installed extensions call these paths, so
 * they cannot change without a new extension release.
 */
export async function extensionUser() {
  const request = currentRequest();
  const user = await tokenUser(env, request);
  return { db: connect(env), bucket: env.AUDIO, jobs: env.JOBS, user, request };
}
