import { parseCookieHeader, serializeCookie } from "@solidjs/web";
import { safeEqualText } from "./crypto";
import { connect } from "./db/client";
import { Refused } from "./errors";
import { SESSION_COOKIE, SESSION_MAX_AGE_SECONDS, sessionCookieValue, signatureOf } from "./session-cookie";
import { findUser, type User } from "./users";

const attributes = { httpOnly: true, secure: true, sameSite: "Lax", path: "/" } as const;

/** The `Set-Cookie` value that signs the browser in as a user at their current session version. */
export async function startedSession(env: Env, user: User): Promise<string> {
  const value = await sessionCookieValue(env.SESSION_SECRET, user.id, user.sessionVersion);
  return serializeCookie(SESSION_COOKIE, value, { ...attributes, maxAge: SESSION_MAX_AGE_SECONDS });
}

/** The `Set-Cookie` value that signs the browser out. */
export const endedSession = (): string => serializeCookie(SESSION_COOKIE, "", { ...attributes, maxAge: 0 });

/**
 * The user the cookie signs in, or undefined. The cookie carries the user id
 * and a session version. A session version different from the stored one
 * is signed out.
 */
export async function sessionUser(env: Env, request: Request): Promise<User | undefined> {
  const value = parseCookieHeader(request.headers.get("Cookie"))[SESSION_COOKIE];
  if (!value) return undefined;
  const [userId, version, expires, signature] = value.split(".");
  if (!userId || !version || !expires || !signature || Number(expires) < Date.now() / 1000) {
    return undefined;
  }
  const expected = await signatureOf(env.SESSION_SECRET, userId, Number(version), Number(expires));
  if (!safeEqualText(signature, expected)) return undefined;
  const user = await findUser(connect(env), userId);
  if (!user || user.sessionVersion !== Number(version)) return undefined;
  return user;
}

/** Cookie only. An extension token is not the person, so it cannot read or manage the account. */
export async function requireSession(env: Env, request: Request): Promise<User> {
  const user = await sessionUser(env, request);
  if (!user) throw new Refused("unauthorized", 401);
  return user;
}
