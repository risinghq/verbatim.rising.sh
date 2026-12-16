import { z } from "zod";
import { Refused } from "./errors";

export interface RequestContext {
  env: Env;
  request: Request;
  url: URL;
  /** The `:id` of the matched path, empty for a path without one. */
  id: string;
}

type Handler = (context: RequestContext) => Response | Promise<Response>;

export interface Route {
  method: "GET" | "POST" | "PUT";
  pattern: URLPattern;
  handle: Handler;
}

export const route = (method: Route["method"], pathname: string, handle: Handler): Route => ({
  method,
  pattern: new URLPattern({ pathname }),
  handle,
});

/** The response of the first route that matches, or undefined when none does. */
export function dispatch(routes: Route[], env: Env, request: Request): Promise<Response> | undefined {
  for (const { method, pattern, handle } of routes) {
    if (method !== request.method) continue;
    const match = pattern.exec(request.url);
    if (!match) continue;
    const id = match.pathname.groups["id"] ?? "";
    return (async () => handle({ env, request, url: new URL(request.url), id }))();
  }
  return undefined;
}

/** The value in the schema's shape. A value that does not fit is refused with its first problem. */
export function parse<T extends z.ZodType>(schema: T, value: unknown): z.output<T> {
  const result = schema.safeParse(value);
  if (!result.success) throw new Refused(result.error.issues[0]?.message ?? "invalid request");
  return result.data;
}

export const parseQuery = <T extends z.ZodType>(schema: T, url: URL): z.output<T> =>
  parse(schema, Object.fromEntries(url.searchParams));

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
