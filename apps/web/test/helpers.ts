import { createExecutionContext, createMessageBatch, getQueueResult } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { createRequestEvent } from "@solidjs/web";
import { provideRequestEvent } from "@solidjs/web/storage";
import { vi } from "vitest";
import {
  acceptInvite,
  createInvite,
  issueToken as issueSiteToken,
  setConsent,
  setRole,
} from "../src/data/account";
import { review } from "../src/data/lessons";
import { Refused } from "../src/server/errors";
import type { Job } from "../src/server/jobs";
import { SESSION_COOKIE, sessionCookieValue } from "../src/server/session-cookie";
import worker from "../src/worker";

/**
 * Runs one job through the Worker's queue handler. Tests send jobs to a queue
 * nothing consumes (vitest.config.ts), so this is the only consumer.
 */
export async function runJob(job: Job, attempts = 1): Promise<{ acked: boolean; retryDelay?: number }> {
  const batch = createMessageBatch<Job>("verbatim-jobs", [
    { id: "m1", timestamp: Date.now(), attempts, body: job },
  ]);
  // getQueueResult drops the retry options, so the delay is read from the call itself.
  const retry = vi.spyOn(batch.messages[0]!, "retry");
  const ctx = createExecutionContext();
  await worker.queue(batch, env);
  const result = await getQueueResult(batch, ctx);
  return { acked: result.explicitAcks.includes("m1"), retryDelay: retry.mock.calls[0]?.[0]?.delaySeconds };
}

export const ORIGIN = "https://verbatim.test";

type Init = {
  method?: string;
  json?: unknown;
  cookie?: string;
  bearer?: string;
  /** The client address Cloudflare reports. */
  address?: string;
  /** A raw body, sent with its type and a Content-Length. */
  raw?: { body: Uint8Array<ArrayBuffer>; type: string };
  headers?: Record<string, string>;
};

/** A plain HTTP request to the Worker: the extension's API, files, sign-in and scoring callbacks. */
export function send(path: string, init: Init = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  if (init.cookie) headers.set("Cookie", init.cookie);
  if (init.bearer) headers.set("Authorization", `Bearer ${init.bearer}`);
  if (init.address) headers.set("CF-Connecting-IP", init.address);
  if (init.json !== undefined) headers.set("Content-Type", "application/json");
  if (init.raw) {
    headers.set("Content-Type", init.raw.type);
    headers.set("Content-Length", String(init.raw.body.byteLength));
  }
  const body = init.raw ? init.raw.body : init.json !== undefined ? JSON.stringify(init.json) : undefined;
  return exports.default.fetch(
    new Request(`${ORIGIN}${path}`, { method: init.method ?? "GET", headers, body, redirect: "manual" }),
  );
}

/** Calls a server function as a request with these headers would. */
export function callWith<Args extends unknown[], Result>(
  headers: Record<string, string>,
  fn: (...args: Args) => Promise<Result>,
  ...args: Args
): Promise<Result> {
  const event = createRequestEvent(new Request(`${ORIGIN}/`, { method: "POST", headers }));
  return provideRequestEvent(event, () => fn(...args));
}

/** The status a call is refused with. Fails when the call succeeds. */
export async function refusal(call: Promise<unknown>): Promise<number> {
  try {
    await call;
  } catch (error) {
    if (error instanceof Refused) return error.status;
    throw error;
  }
  throw new Error("the call was not refused");
}

/** The session cookie of a user, forged with the test secret. The Google callback is tested on its own. */
export async function signIn(userId: string, version = 0): Promise<string> {
  return `${SESSION_COOKIE}=${await sessionCookieValue(env.SESSION_SECRET, userId, version)}`;
}

export type Client = ReturnType<typeof clientFor>;

/** A signed-in user: the site's server functions and files, and the extension's API. */
export function clientFor(id: string, cookie: string) {
  const run = <Args extends unknown[], Result>(fn: (...args: Args) => Promise<Result>, ...args: Args) =>
    callWith({ Cookie: cookie }, fn, ...args);
  let token: Promise<string> | undefined;
  return {
    id,
    cookie,
    run,
    /** The status the call is refused with. */
    refused: <Args extends unknown[]>(fn: (...args: Args) => Promise<unknown>, ...args: Args) =>
      refusal(run(fn, ...args)),
    send: (path: string, init: Init = {}) => send(path, { ...init, cookie }),
    /** A request from this person's connected extension. */
    extension: async (path: string, init: Init = {}) => {
      token ??= run(issueSiteToken, "Test browser").then((issued) => issued.token);
      return send(path, { ...init, bearer: await token });
    },
  };
}

let people = 0;

/** A user as a first Google sign-in makes them, signed in. */
export async function signUp(name = `Person ${++people}`): Promise<Client> {
  const id = crypto.randomUUID();
  await env.DB.prepare("INSERT INTO users (id, email, name) VALUES (?, ?, ?)")
    .bind(id, `${id}@example.com`, name)
    .run();
  return clientFor(id, await signIn(id));
}

/** A tutor and a student paired through an invite, both consenting to recording. */
export async function pair(): Promise<{ tutor: Client; student: Client }> {
  const tutor = await signUp("Tina Tutor");
  const student = await signUp("Sam Student");
  await tutor.run(setRole, "tutor");
  await student.run(setRole, "student");
  const { code } = await tutor.run(createInvite);
  await student.run(acceptInvite, code);
  await tutor.run(setConsent, "yes");
  await student.run(setConsent, "yes");
  return { tutor, student };
}

export const audioBytes = (size: number) => new Uint8Array(size).map((_, i) => i % 251);

export const HEADER_BYTES = 146;
export const CLUSTER_BYTES = 20_000;
export const CLUSTER_MS = 5000;

/**
 * A recording shaped like Chrome's WebM: a header, then clusters of unknown
 * size every five seconds, each opening with a four-byte Timecode.
 */
export function webm(clusters: number): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(HEADER_BYTES + clusters * CLUSTER_BYTES);
  bytes.set([0x1a, 0x45, 0xdf, 0xa3]);
  for (let i = 0; i < clusters; i++) {
    const time = i * CLUSTER_MS;
    bytes.set(
      [0x1f, 0x43, 0xb6, 0x75, 0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xe7, 0x84].concat([
        time >>> 24,
        (time >>> 16) & 0xff,
        (time >>> 8) & 0xff,
        time & 0xff,
      ]),
      HEADER_BYTES + i * CLUSTER_BYTES,
    );
  }
  return bytes;
}

type Segment = { avg_logprob: number; words: { word: string; start: number; end: number }[] };

/** Whisper's answer for one piece, in seconds from the piece's start. */
export const heard = (...segments: Segment[]) => ({ text: "", segments });
export const segment = (avg_logprob: number, ...words: [string, number, number][]): Segment => ({
  avg_logprob,
  words: words.map(([word, start, end]) => ({ word, start, end })),
});

/** The R2 key of a lesson's current recording. */
export async function audioKeyOf(lessonId: string): Promise<string> {
  const row = await env.DB.prepare("SELECT audio_key FROM lessons WHERE id = ?")
    .bind(lessonId)
    .first<{ audio_key: string }>();
  return row!.audio_key;
}

/** The JSON of a response that must have succeeded. */
export async function ok<T>(sent: Promise<Response>): Promise<T> {
  const res = await sent;
  if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
  return (res.status === 204 ? undefined : await res.json()) as T;
}

/**
 * A finished lesson with three caption lines and a recording. The student says
 * the second line, which runs from 2 to 4 seconds into the call.
 */
export async function recordedLesson(
  tutor: Client,
  student: Client,
): Promise<{ lessonId: string; lineIds: string[] }> {
  const { id: lessonId } = await ok<{ id: string }>(tutor.extension("/api/lessons", { method: "POST" }));
  await ok(
    tutor.extension(`/api/lessons/${lessonId}/lines`, {
      method: "POST",
      json: {
        lines: [
          { order: 0, text: "Tell me about your week.", startMs: 0, endMs: 2000, speakerLabel: "Tina Tutor" },
          {
            order: 1,
            text: "I went to the library yesterday.",
            startMs: 2000,
            endMs: 4000,
            speakerLabel: "Sam Student",
          },
          { order: 2, text: "What did you read?", startMs: 4000, endMs: 6000, speakerLabel: "Tina Tutor" },
        ],
      },
    }),
  );
  await ok(tutor.extension(`/api/lessons/${lessonId}/finish`, { method: "POST" }));
  await ok(
    tutor.extension(`/api/lessons/${lessonId}/audio?durationMs=6000`, {
      method: "PUT",
      raw: { body: audioBytes(4096), type: "audio/webm" },
    }),
  );
  // These bytes hold no WebM cluster, so the transcript job keeps the caption lines.
  await runJob({ kind: "transcribe", lessonId, audioKey: await audioKeyOf(lessonId) });
  const { lines } = await student.run(review, lessonId);
  return { lessonId, lineIds: lines.toSorted((a, b) => a.order - b.order).map((line) => line.id) };
}
