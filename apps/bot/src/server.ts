import { timingSafeEqual } from "node:crypto";
import type { CallRequest } from "./call";

/** A call the server started, as the server sees it. */
export type RunningCall = { end: () => Promise<void> };

export type ServerDeps = {
  secret: string;
  origins: string[];
  /** Starts a call. `gone` runs once the call has left, for any reason. */
  start: (request: CallRequest, gone: () => void) => RunningCall;
};

const LESSON_ID = /^[\w-]{1,64}$/;
const MEET_URL = /^https:\/\/meet\.google\.com\/[a-z]{3}-[a-z]{4}-[a-z]{3}$/;

/** The HTTP face of the bot: the Worker starts and ends calls here. */
export function createServer(deps: ServerDeps) {
  const calls = new Map<string, RunningCall>();
  const expected = Buffer.from(`Bearer ${deps.secret}`);

  const authorized = (request: Request) => {
    const given = Buffer.from(request.headers.get("authorization") ?? "");
    return given.length === expected.length && timingSafeEqual(given, expected);
  };

  return {
    calls,
    async fetch(request: Request): Promise<Response> {
      if (!authorized(request)) return new Response("unauthorized", { status: 401 });
      const path = new URL(request.url).pathname;
      if (request.method === "POST" && path === "/calls") {
        const body = await request.json().catch(() => null);
        const call = parseCall(body, deps.origins);
        if (typeof call === "string") return new Response(call, { status: 400 });
        if (calls.has(call.lessonId)) return new Response(null, { status: 202 });
        // A call ended by DELETE may finish leaving after the same lesson started a new one.
        const running: RunningCall = deps.start(call, () => {
          if (calls.get(call.lessonId) === running) calls.delete(call.lessonId);
        });
        calls.set(call.lessonId, running);
        return new Response(null, { status: 202 });
      }
      const ending = request.method === "DELETE" && /^\/calls\/([\w-]{1,64})$/.exec(path);
      if (ending) {
        const call = calls.get(ending[1]!);
        if (!call) return new Response("no such call", { status: 404 });
        calls.delete(ending[1]!);
        void call.end();
        return new Response(null, { status: 204 });
      }
      return new Response("not found", { status: 404 });
    },
  };
}

function parseCall(body: unknown, origins: string[]): CallRequest | string {
  if (!body || typeof body !== "object") return "expected a JSON object";
  const { lessonId, meetUrl, origin } = body as Record<string, unknown>;
  if (typeof lessonId !== "string" || !LESSON_ID.test(lessonId)) return "bad lessonId";
  if (typeof meetUrl !== "string" || !MEET_URL.test(meetUrl)) return "bad meetUrl";
  if (typeof origin !== "string" || !origins.includes(origin)) return "origin not allowed";
  return { lessonId, meetUrl, origin };
}
