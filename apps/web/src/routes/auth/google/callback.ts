import { env } from "cloudflare:workers";
import { parseCookieHeader } from "@solidjs/web";
import type { APIHandler } from "filesystem-routing/api";
import { safeEqualText } from "../../../server/crypto";
import { connect } from "../../../server/db/client";
import { identify } from "../../../server/google";
import { HANDSHAKE_COOKIE, handshakeCookie } from "../../../server/handshake-cookie";
import { redirect } from "../../../server/http";
import { startedSession } from "../../../server/session";
import { findOrCreateUser } from "../../../server/users";

/** Google sends the browser back here (`CALLBACK_PATH`). The site shows a failure from the `login` query. */
export const GET: APIHandler = async ({ request }) => {
  const url = new URL(request.url);
  const cookies = parseCookieHeader(request.headers.get("Cookie"));
  const [state = "", verifier = ""] = (cookies[HANDSHAKE_COOKIE] ?? "").split(".");
  const spent = handshakeCookie("", 0);

  const code = url.searchParams.get("code");
  if (!code || !state || !safeEqualText(state, url.searchParams.get("state") ?? "")) {
    return redirect("/?login=failed", 303, [spent]);
  }
  const identity = await identify(env, url.origin, code, verifier);
  if (!identity) return redirect("/?login=failed", 303, [spent]);

  const user = await findOrCreateUser(connect(env), identity);
  return redirect("/", 303, [spent, await startedSession(env, user)]);
};
