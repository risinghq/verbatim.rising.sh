import { env } from "cloudflare:workers";
import { describe, expect, it, vi } from "vitest";
import type { ServerFunction } from "@solidjs/web/server-functions/server";
import { issueToken, me, revokeToken, tokens } from "../src/data/account";
import { callWith, ORIGIN, refusal, send, signUp } from "./helpers";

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
async function startSignIn() {
  const res = await send("/auth/google");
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

/** Finishes a lesson that does not exist: 404 for a token that is let in. */
const useToken = (bearer: string, address?: string) =>
  send("/api/lessons/missing/finish", { method: "POST", bearer, address });

describe("API tokens", () => {
  it("open the extension's API and nothing of the site", async () => {
    const ana = await signUp("Ana");
    const issued = await ana.run(issueToken, "Chrome");

    expect((await useToken(issued.token)).status).toBe(404);
    expect((await send("/api/me/export", { bearer: issued.token })).status).toBe(401);
    expect(await refusal(callWith({ Authorization: `Bearer ${issued.token}` }, tokens))).toBe(401);

    const listed = await ana.run(tokens);
    expect(listed).toEqual([expect.objectContaining({ id: issued.id, lastUsedAt: Date.now() })]);
    expect(listed[0]).not.toHaveProperty("token");

    await ana.run(revokeToken, issued.id);
    expect((await useToken(issued.token)).status).toBe(401);
  });

  it("locks an address out after five unknown tokens in 15 minutes", async () => {
    const ana = await signUp("Ana");
    const { token } = await ana.run(issueToken, "Chrome");
    for (let attempt = 1; attempt <= 5; attempt++) {
      expect((await useToken(`vb_guess${attempt}`, "203.0.113.9")).status).toBe(401);
    }
    const locked = await useToken("vb_guess6", "203.0.113.9");
    expect(locked.status).toBe(429);
    expect(locked.headers.get("Retry-After")).toBe("900");

    // A valid token still works from the locked address; another address is not locked.
    expect((await useToken(token, "203.0.113.9")).status).toBe(404);
    expect((await useToken("vb_guess7", "198.51.100.1")).status).toBe(401);

    vi.setSystemTime(Date.now() + 15 * 60 * 1000 + 1000);
    expect((await useToken("vb_guess8", "203.0.113.9")).status).toBe(401);
  });
});

const call = (headers: Record<string, string>) => {
  const { id } = tokens as ServerFunction<[], unknown>;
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
