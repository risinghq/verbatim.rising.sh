import { serializeCookie } from "@solidjs/web";

/** Carries the state and verifier of one Google sign-in from the redirect to its callback. */
export const HANDSHAKE_COOKIE = "verbatim_google";
export const HANDSHAKE_SECONDS = 10 * 60;

export const handshakeCookie = (value: string, maxAge: number) =>
  serializeCookie(HANDSHAKE_COOKIE, value, {
    httpOnly: true,
    secure: true,
    sameSite: "Lax",
    path: "/auth",
    maxAge,
  });
