import { env } from "cloudflare:workers";
import { parseCookieHeader } from "@solidjs/web";
import type { APIHandler } from "filesystem-routing/api";
import { safeEqualText } from "../../../server/crypto";
import { connect } from "../../../server/db/client";
import { identify } from "../../../server/people/google";
import { HANDSHAKE_COOKIE, handshakeCookie } from "../../../server/people/handshake-cookie";
import { redirect } from "../../../server/http";
import { failedPath, returnPath } from "../../../server/people/return-path";
import { startedSession } from "../../../server/people/session";
import { findOrCreateUser } from "../../../server/people/users";

/** Google sends the browser back here (`CALLBACK_PATH`). The site shows a failure from the `login` query. */
export const GET: APIHandler = async ({ request }) => {
  const url = new URL(request.url);
  const cookies = parseCookieHeader(request.headers.get("Cookie"));
  // The page to come back to is last, because a path can hold dots.
  const [state = "", verifier = "", ...page] = (cookies[HANDSHAKE_COOKIE] ?? "").split(".");
  const next = returnPath(page.join("."));
  const spent = handshakeCookie("", 0);

  const code = url.searchParams.get("code");
  if (!code || !state || !safeEqualText(state, url.searchParams.get("state") ?? "")) {
    return redirect(failedPath(next), 303, [spent]);
  }
  const identity = await identify(env, url.origin, code, verifier);
  if (!identity) return redirect(failedPath(next), 303, [spent]);

  const user = await findOrCreateUser(connect(env), identity);
  return redirect(next, 303, [spent, await startedSession(env, user)]);
};
