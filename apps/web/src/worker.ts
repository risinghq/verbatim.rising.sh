/// <reference types="@solidjs/vite-plugin/virtual-modules" />
import { handleRequest } from "virtual:solid-ssr-handler";
import { respond } from "@solidjs/web";
import { Refused } from "./server/errors";
import { handleJobs } from "./server/jobs";
import type { Job } from "./server/queue";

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

export default {
  fetch: (request) => handleRequest(request, { serverFunctions: { wrapInvocation: refusable } }),
  queue: handleJobs,
} satisfies ExportedHandler<Env, Job>;
