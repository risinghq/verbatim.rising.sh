import type { APIEvent } from "filesystem-routing/api";
import { z } from "zod";
import { Refused } from "./errors";

/** The id in the path of an `[id]` route. */
export const pathId = (event: APIEvent): string => event.params?.["id"] ?? "";

/** What every recorded take sends beside its audio. */
export const takeQuery = z.object({ durationMs: z.coerce.number().positive() });

/** The value in the schema's shape. A value that does not fit is refused with its first problem. */
export function parse<T extends z.ZodType>(schema: T, value: unknown): z.output<T> {
  const result = schema.safeParse(value);
  if (!result.success) throw new Refused(result.error.issues[0]?.message ?? "invalid request");
  return result.data;
}

export const parseQuery = <T extends z.ZodType>(schema: T, request: Request): z.output<T> =>
  parse(schema, Object.fromEntries(new URL(request.url).searchParams));

/** A body that is not JSON is refused by the schema, like any other value that does not fit. */
export const parseBody = async <T extends z.ZodType>(schema: T, request: Request): Promise<z.output<T>> =>
  parse(schema, await request.json().catch(() => undefined));

/** The JSON answer for a failed request. An unexpected failure is logged and kept from the caller. */
export function errorResponse(error: unknown): Response {
  if (error instanceof Refused) {
    return Response.json({ error: error.message }, { status: error.status, headers: error.headers });
  }
  console.error(error);
  return Response.json({ error: "internal error" }, { status: 500 });
}

export function redirect(location: string, status: 302 | 303, cookies: string[] = []): Response {
  const headers = new Headers({ Location: location });
  for (const cookie of cookies) headers.append("Set-Cookie", cookie);
  return new Response(null, { status, headers });
}
