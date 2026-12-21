import { afterEach, expect, test } from "bun:test";
import type { CallRequest } from "../src/call";
import { createServer } from "../src/server";

const SECRET = "s".repeat(32);
const ORIGIN = "https://verbatim.rising.sh";
const CALL = { lessonId: "lesson-1", meetUrl: "https://meet.google.com/abc-defg-hij", origin: ORIGIN };

let servers: ReturnType<typeof Bun.serve>[] = [];
afterEach(() => {
  for (const server of servers) server.stop(true);
  servers = [];
});

/** Serves the bot with calls that only record what happened to them. */
function serve() {
  const started: CallRequest[] = [];
  const ended: string[] = [];
  const gone = new Map<string, () => void>();
  const bot = createServer({
    secret: SECRET,
    origins: [ORIGIN],
    start(request, onGone) {
      started.push(request);
      gone.set(request.lessonId, onGone);
      return { end: async () => void ended.push(request.lessonId) };
    },
  });
  const server = Bun.serve({ port: 0, fetch: bot.fetch });
  servers.push(server);
  const call = (method: string, path: string, body?: unknown, secret = SECRET) =>
    fetch(new URL(path, server.url), {
      method,
      headers: { authorization: `Bearer ${secret}` },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  return { call, started, ended, gone, calls: bot.calls };
}

test("refuses a request without the secret", async () => {
  const bot = serve();
  const response = await bot.call("POST", "/calls", CALL, "t".repeat(32));
  expect(response.status).toBe(401);
  expect(bot.started).toEqual([]);
});

test("refuses a call that is not a Meet link", async () => {
  const bot = serve();
  const response = await bot.call("POST", "/calls", { ...CALL, meetUrl: "https://zoom.us/j/123" });
  expect(response.status).toBe(400);
  expect(bot.started).toEqual([]);
});

test("refuses to call back an origin outside the allowlist", async () => {
  const bot = serve();
  const response = await bot.call("POST", "/calls", { ...CALL, origin: "https://example.com" });
  expect(response.status).toBe(400);
  expect(await response.text()).toBe("origin not allowed");
});

test("starts one call per lesson", async () => {
  const bot = serve();
  expect((await bot.call("POST", "/calls", CALL)).status).toBe(202);
  expect((await bot.call("POST", "/calls", CALL)).status).toBe(202);
  expect(bot.started).toEqual([CALL]);
});

test("ends a running call and forgets it", async () => {
  const bot = serve();
  await bot.call("POST", "/calls", CALL);
  expect((await bot.call("DELETE", "/calls/lesson-1")).status).toBe(204);
  expect(bot.ended).toEqual(["lesson-1"]);
  expect((await bot.call("DELETE", "/calls/lesson-1")).status).toBe(404);
});

test("a call that left on its own frees the lesson for a new one", async () => {
  const bot = serve();
  await bot.call("POST", "/calls", CALL);
  bot.gone.get("lesson-1")!();
  await bot.call("POST", "/calls", CALL);
  expect(bot.started).toHaveLength(2);
});

test("an old call that finishes leaving keeps the new call of its lesson", async () => {
  const bot = serve();
  await bot.call("POST", "/calls", CALL);
  const oldGone = bot.gone.get("lesson-1")!;
  await bot.call("DELETE", "/calls/lesson-1");
  await bot.call("POST", "/calls", CALL);
  oldGone();
  expect(bot.calls.has("lesson-1")).toBe(true);
});
