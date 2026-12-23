import { env } from "cloudflare:workers";
import type { APIHandler } from "filesystem-routing/api";
import { authorizeUrl, newHandshake } from "../../../server/people/google";
import { HANDSHAKE_SECONDS, handshakeCookie } from "../../../server/people/handshake-cookie";
import { redirect } from "../../../server/http";
import { returnPath } from "../../../server/people/return-path";

/** Sends the browser to Google's sign-in page. `next` is the page to come back to. */
export const GET: APIHandler = async ({ request }) => {
  const handshake = newHandshake();
  const { origin, searchParams } = new URL(request.url);
  const next = returnPath(searchParams.get("next"));
  return redirect(await authorizeUrl(env.GOOGLE_CLIENT_ID, origin, handshake), 302, [
    handshakeCookie([handshake.state, handshake.verifier, next].join("."), HANDSHAKE_SECONDS),
  ]);
};
