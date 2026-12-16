/// <reference types="@solidjs/vite-plugin/virtual-modules" />
import { handleServerFunctionRequest } from "virtual:solid-server-function-handler";
import { respond } from "@solidjs/web";
import { Refused } from "./errors";
import { dispatch, errorResponse } from "./http";
import { handleJobs, type Job } from "./jobs";
import { authRoutes } from "./routes/auth";
import { extensionRoutes } from "./routes/extension";
import { fileRoutes } from "./routes/files";
import { scoringRoutes } from "./routes/scoring";

const routes = [...authRoutes, ...scoringRoutes, ...extensionRoutes, ...fileRoutes];

/** Runs a server function. Production hides a thrown error's message, so a refusal travels as a value. */
async function refusable(run: () => unknown): Promise<unknown> {
  try {
    return await run();
  } catch (error) {
    if (!(error instanceof Refused)) throw error;
    const { message, status, headers } = error;
    throw respond({ message, status }, { status, headers });
  }
}

async function handle(request: Request, env: Env): Promise<Response> {
  const { pathname } = new URL(request.url);
  if (pathname.startsWith("/_server/")) {
    return handleServerFunctionRequest(request, { wrapInvocation: refusable });
  }
  const response = dispatch(routes, env, request);
  if (response) return response;
  if (pathname.startsWith("/api/")) return Response.json({ error: "not found" }, { status: 404 });
  // The SPA is public: it asks who is signed in and shows sign-in to a stranger.
  return env.ASSETS.fetch(request);
}

export default {
  fetch: (request, env) => handle(request, env).catch(errorResponse),
  queue: handleJobs,
} satisfies ExportedHandler<Env, Job>;
