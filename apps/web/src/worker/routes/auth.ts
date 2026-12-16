import { parseCookieHeader, serializeCookie } from "@solidjs/web";
import { safeEqualText } from "../crypto";
import { connect } from "../db/client";
import { authorizeUrl, CALLBACK_PATH, identify, newHandshake } from "../google";
import { redirect, route } from "../http";
import { endedSession, sessionUser, startedSession } from "../session";
import { findOrCreateUser, revokeSessions } from "../users";

const HANDSHAKE_COOKIE = "verbatim_google";
const HANDSHAKE_SECONDS = 10 * 60;

const handshakeCookie = (value: string, maxAge: number) =>
  serializeCookie(HANDSHAKE_COOKIE, value, {
    httpOnly: true,
    secure: true,
    sameSite: "Lax",
    path: "/auth",
    maxAge,
  });

/** Google sign-in and sign-out. The SPA shows the outcome from the `login` query. */
export const authRoutes = [
  route("GET", "/auth/google", async ({ env, url }) => {
    const handshake = newHandshake();
    return redirect(await authorizeUrl(env.GOOGLE_CLIENT_ID, url.origin, handshake), 302, [
      handshakeCookie(`${handshake.state}.${handshake.verifier}`, HANDSHAKE_SECONDS),
    ]);
  }),

  route("GET", CALLBACK_PATH, async ({ env, request, url }) => {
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
  }),

  // Signing out anywhere signs out every browser, so a copied cookie dies with it.
  route("POST", "/logout", async ({ env, request }) => {
    const user = await sessionUser(env, request);
    if (user) await revokeSessions(connect(env), user.id);
    return redirect("/", 303, [endedSession()]);
  }),
];
