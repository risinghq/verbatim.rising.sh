import { env } from "cloudflare:workers";
import type { APIHandler } from "filesystem-routing/api";
import { authorizeUrl, newHandshake } from "../../../server/google";
import { HANDSHAKE_SECONDS, handshakeCookie } from "../../../server/handshake-cookie";
import { redirect } from "../../../server/http";

/** Sends the browser to Google's sign-in page. */
export const GET: APIHandler = async ({ request }) => {
  const handshake = newHandshake();
  const { origin } = new URL(request.url);
  return redirect(await authorizeUrl(env.GOOGLE_CLIENT_ID, origin, handshake), 302, [
    handshakeCookie(`${handshake.state}.${handshake.verifier}`, HANDSHAKE_SECONDS),
  ]);
};
