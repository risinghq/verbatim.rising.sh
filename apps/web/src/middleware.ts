import routes from "virtual:file-routes";
import type { StartMiddleware } from "@solidjs/vite-plugin";
import { createAPIHandler } from "filesystem-routing/api";
import { errorResponse } from "./server/http";

/** An HTTP endpoint answers its errors as JSON. Server functions report their own. */
const jsonErrors: StartMiddleware = async (_event, next) => {
  try {
    return await next();
  } catch (error) {
    return errorResponse(error);
  }
};

/** No route took the path, and a program calling the API wants a 404 rather than the page. */
const unknownEndpoint: StartMiddleware = ({ request }, next) =>
  new URL(request.url).pathname.startsWith("/api/")
    ? Response.json({ error: "not found" }, { status: 404 })
    : next();

export default [jsonErrors, createAPIHandler(routes), unknownEndpoint] satisfies StartMiddleware[];
