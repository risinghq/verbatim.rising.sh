import { configureServerFunctionsClient, UNKNOWN_HEADER } from "@solidjs/web/server-functions/client";
import type { HeardWord } from "../shared/analysis";
import type { ModelTake } from "../shared/notes";

/** Fired when a call comes back 401, so the shell can show sign-in. */
export const SIGNED_OUT_EVENT = "verbatim:signed-out";

/**
 * Fired when the server no longer knows this build's functions: the tab was
 * opened before a deploy. A poll that fails keeps its last value on screen, so
 * without this the page would stop updating and not say so.
 */
export const OUTDATED_EVENT = "verbatim:outdated";

const NO_CONNECTION = "Could not reach Verbatim. Check your connection and try again.";
const UNEXPECTED = "Something went wrong. Try again.";

/** Errors the browser raises itself. Their words are for a developer. */
const CODE_ERRORS = [TypeError, ReferenceError, RangeError, SyntaxError];

export async function send(address: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const response = await fetch(address, init).catch((cause: unknown) => {
    // A browser's own words for a request that never arrived mean nothing to a reader.
    if (cause instanceof TypeError) throw new Error(NO_CONNECTION, { cause });
    throw cause;
  });
  if (response.status === 401) window.dispatchEvent(new Event(SIGNED_OUT_EVENT));
  if (response.headers.has(UNKNOWN_HEADER)) window.dispatchEvent(new Event(OUTDATED_EVENT));
  return response;
}

/** Server functions go through the same signed-out check as the plain endpoints below. */
export function watchServerFunctions(): void {
  configureServerFunctionsClient({ fetch: send });
}

// A take can be larger than a server function call may be, so audio goes to plain endpoints.
async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await send(path, init);
  if (!response.ok) {
    const payload = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new RequestFailed(payload?.error ?? `Request failed (${response.status})`, response.status);
  }
  return (await response.json()) as T;
}

/** A plain endpoint's refusal, with its status like a server function's. */
export class RequestFailed extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

function upload<T>(
  method: "POST" | "PUT",
  path: string,
  take: Blob,
  query: Record<string, number | string>,
  headers: Record<string, string> = {},
): Promise<T> {
  const search = Object.entries(query).map(
    ([key, value]) => `${key}=${typeof value === "number" ? Math.round(value) : value}`,
  );
  return request<T>(`${path}?${search.join("&")}`, {
    method,
    body: take,
    headers: { "Content-Type": take.type || "application/octet-stream", ...headers },
  });
}

export const saveModelTake = (noteId: string, take: Blob, durationMs: number) =>
  upload<ModelTake>("PUT", `/api/annotations/${noteId}/model`, take, { durationMs });

export const saveCardTake = (cardId: string, take: Blob, durationMs: number) =>
  upload<{ id: string }>("POST", `/api/cards/${cardId}/takes`, take, { durationMs });

export const saveAgendaTake = (itemId: string, take: Blob, durationMs: number, part?: number) =>
  upload<{ id: string }>(
    "POST",
    `/api/agenda/${itemId}/takes`,
    take,
    part === undefined ? { durationMs } : { durationMs, part },
  );

/** agoMs is how long before this call the piece started. */
export const saveLivePiece = (
  lessonId: string,
  piece: Blob,
  agoMs: number,
  voice: "own" | "partner" = "own",
) => upload<{ lines: number }>("POST", `/api/lessons/${lessonId}/live`, piece, { agoMs, voice });

/** The same for a guest, who has a pass and no session. */
export const saveGuestPiece = (pass: string, piece: Blob, agoMs: number) =>
  upload<{ lines: number }>("POST", "/api/guest/live", piece, { agoMs }, { "X-Guest-Pass": pass });

/** Takes Review.heardWordsUrl. */
export const heardWords = (url: string) => request<HeardWord[]>(url);

/** A plain link downloads it: the response is a JSON attachment. */
export const EXPORT_URL = "/api/me/export";

/** Whether a call was refused because the thing it names is not there. */
export const isNotFound = (cause: unknown): boolean =>
  typeof cause === "object" && cause !== null && "status" in cause && cause.status === 404;

/**
 * Turns a thrown value into a sentence for the screen. A server function that
 * refuses a call throws a plain `{ message, status }`, not an Error.
 */
export function errorMessage(cause: unknown): string {
  // Solid's mark on a call the running version does not know, from a tab opened
  // before a deploy or a secret change. A reload would drop a take being recorded,
  // so the person chooses when.
  if (typeof cause === "object" && cause !== null && "unknownFunction" in cause) {
    return "Verbatim was updated. Reload the page and try again.";
  }
  // A page whose code did not arrive: no connection, or a deploy since the tab opened
  // removed the file. The browser may keep the failure, so only a reload tries again.
  if (cause instanceof TypeError && /module|import/i.test(cause.message)) {
    return "This page did not load. Check your connection and reload.";
  }
  if (CODE_ERRORS.some((kind) => cause instanceof kind)) return UNEXPECTED;
  if (
    typeof cause === "object" &&
    cause !== null &&
    "message" in cause &&
    typeof cause.message === "string"
  ) {
    return cause.message;
  }
  return UNEXPECTED;
}
