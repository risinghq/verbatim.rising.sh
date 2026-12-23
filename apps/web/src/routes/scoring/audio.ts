import { env } from "cloudflare:workers";
import type { APIHandler } from "filesystem-routing/api";
import { connect } from "../../server/db/client";
import { authorizeRun, serveRunAudio } from "../../server/review/scoring";

/** Replicate reads a run's recording here (`SCORING_AUDIO_PATH`). A run-scoped signed token stands in for a session. */
export const GET: APIHandler = async ({ request }) => {
  const runId = await authorizeRun(env, new URL(request.url), "audio");
  if (runId instanceof Response) return runId;
  return serveRunAudio(env, connect(env), runId, request);
};
