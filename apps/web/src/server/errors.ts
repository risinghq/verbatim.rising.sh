/** A request the domain turns down. The message is shown to the person as is. */
export class Refused extends Error {
  constructor(
    message: string,
    readonly status: 400 | 401 | 403 | 404 | 409 | 411 | 413 | 429 | 503 = 400,
    readonly headers: Record<string, string> = {},
  ) {
    super(message);
  }
}

export const notFound = (message: string) => new Refused(message, 404);
export const forbidden = (message: string) => new Refused(message, 403);
export const conflict = (message: string) => new Refused(message, 409);

/** A remote model is starting or overloaded; the same job can run again later. */
export class Unavailable extends Error {}

/** A bounded message for a failed worker call. */
export function reason(cause: unknown, fallback: string): string {
  const message = cause instanceof Error ? cause.message : String(cause);
  return message.trim() === "" ? fallback : message.slice(0, 500);
}
