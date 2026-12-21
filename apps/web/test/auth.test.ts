import { env } from "cloudflare:workers";
import { describe, expect, it, vi } from "vitest";
import type { ServerFunction } from "@solidjs/web/server-functions/server";
import { me } from "../src/data/account";
import { lessons } from "../src/data/lessons";
import { callWith, ORIGIN, send, signUp } from "./helpers";

const base64url = (value: unknown) =>
  btoa(JSON.stringify(value)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");

const idToken = (claims: Record<string, unknown>) =>
  `${base64url({ alg: "RS256" })}.${base64url(claims)}.signature`;

const googleClaims = (overrides: Record<string, unknown> = {}) => ({
  aud: env.GOOGLE_CLIENT_ID,
  iss: "https://accounts.google.com",
  exp: Math.floor(Date.now() / 1000) + 3600,
  email: "Ana.Learner@Example.com",
  email_verified: true,
  name: "Ana Learner",
  ...overrides,
});

/** Google's token endpoint answers with an id_token carrying these claims. */
function stubGoogle(claims: Record<string, unknown>) {
  const fetch = vi.fn(async (input: RequestInfo | URL) => {
    if (String(input) !== "https://oauth2.googleapis.com/token")
      throw new Error(`unexpected fetch ${String(input)}`);
    return Response.json({ id_token: idToken(claims) });
  });
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

const cookieValue = (res: Response, name: string) =>
  res.headers
    .getSetCookie()
    .find((line) => line.startsWith(`${name}=`))
    ?.split(";")[0];

/** Starts a sign-in and returns the handshake cookie and the state Google would echo. */
async function startSignIn(next?: string) {
  const res = await send(`/auth/google${next === undefined ? "" : `?next=${encodeURIComponent(next)}`}`);
  expect(res.status).toBe(302);
  const location = new URL(res.headers.get("Location")!);
  expect(location.origin).toBe("https://accounts.google.com");
  expect(location.searchParams.get("redirect_uri")).toBe("https://verbatim.test/auth/google/callback");
  return { handshake: cookieValue(res, "verbatim_google")!, state: location.searchParams.get("state")! };
}

async function signInOnce() {
  const { handshake, state } = await startSignIn();
  const res = await send(`/auth/google/callback?code=abc&state=${state}`, { headers: { Cookie: handshake } });
  expect(res.status).toBe(303);
  expect(res.headers.get("Location")).toBe("/");
  const session = cookieValue(res, "verbatim_session");
  expect(session).toBeDefined();
  const user = await callWith({ Cookie: session! }, me);
  expect(user).not.toBeNull();
  return { user: user!, session: session! };
}

describe("Google sign-in", () => {
  it("makes the user on the first sign-in and signs the same user in again", async () => {
    stubGoogle(googleClaims());
    const first = await signInOnce();
    expect(first.user).toMatchObject({ email: "ana.learner@example.com", name: "Ana Learner" });
    expect((await signInOnce()).user.id).toBe(first.user.id);
  });

  it.each([
    ["/room", "/room"],
    ["/join/ABC234?login=failed", "/join/ABC234"],
    ["/lessons/a.b?tab=plan", "/lessons/a.b?tab=plan"],
    ["https://evil.test/room", "/"],
    ["//evil.test", "/"],
    ["/\\evil.test", "/"],
    ["/.//evil.test", "/"],
    ["/auth/google", "/"],
  ])("asked to come back to %s, goes to %s", async (next, landing) => {
    stubGoogle(googleClaims());
    const { handshake, state } = await startSignIn(next);
    const back = (query: string) =>
      send(`/auth/google/callback?${query}`, { headers: { Cookie: handshake } });
    expect((await back(`code=abc&state=${state}`)).headers.get("Location")).toBe(landing);
    const refused = (await back(`error=access_denied&state=${state}`)).headers.get("Location")!;
    const page = new URL(refused, ORIGIN);
    expect(page.origin).toBe(ORIGIN);
    expect(page.searchParams.get("login")).toBe("failed");
    expect(page.pathname).toBe(new URL(landing, ORIGIN).pathname);
  });

  it("signs every browser out when one signs out", async () => {
    stubGoogle(googleClaims());
    const laptop = await signInOnce();
    const phone = await signInOnce();
    const out = await send("/logout", { method: "POST", cookie: laptop.session });
    expect(out.status).toBe(303);
    expect(await callWith({ Cookie: laptop.session }, me)).toBeNull();
    expect(await callWith({ Cookie: phone.session }, me)).toBeNull();
    expect((await signInOnce()).user.id).toBe(laptop.user.id);
  });

  // Overrides are functions so they read the faked clock, not the one at collection.
  it.each([
    ["a state that does not match the cookie", () => ({}), "forged"],
    ["an unverified email", () => ({ email_verified: false }), undefined],
    ["a token for another app", () => ({ aud: "other-app" }), undefined],
    ["an expired token", () => ({ exp: Math.floor(Date.now() / 1000) - 1 }), undefined],
  ])("refuses %s", async (_case, overrides, forgedState) => {
    stubGoogle(googleClaims(overrides()));
    const { handshake, state } = await startSignIn();
    const res = await send(`/auth/google/callback?code=abc&state=${forgedState ?? state}`, {
      headers: { Cookie: handshake },
    });
    expect(res.status).toBe(303);
    expect(res.headers.get("Location")).toBe("/?login=failed");
    expect(cookieValue(res, "verbatim_session")).toBeUndefined();
  });
});

const call = (headers: Record<string, string>) => {
  const { id } = lessons as ServerFunction<[], unknown>;
  return send(`/_server/data/${id}`, { method: "POST", headers: { Origin: ORIGIN, ...headers } });
};

describe("server functions over the wire", () => {
  it("answer the site's own pages and refuse a stranger and another site", async () => {
    const ana = await signUp("Ana");
    expect((await call({ Cookie: ana.cookie })).status).toBe(200);

    const stranger = await call({});
    expect(stranger.status).toBe(401);
    expect(await stranger.text()).toContain("unauthorized");
    expect((await call({ Cookie: ana.cookie, Origin: "https://evil.test" })).status).toBe(403);
  });
});
