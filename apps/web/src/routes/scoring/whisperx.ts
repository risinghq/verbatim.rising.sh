import { env } from "cloudflare:workers";
import type { APIHandler } from "filesystem-routing/api";
import { connect } from "../../server/db/client";
import { acceptPrediction, authorizeRun } from "../../server/review/scoring";

/** Replicate reports a run's result here (`SCORING_CALLBACK_PATH`). A run-scoped signed token stands in for a session. */
export const POST: APIHandler = async ({ request }) => {
  const runId = await authorizeRun(env, new URL(request.url), "callback");
  if (runId instanceof Response) return runId;
  return acceptPrediction(connect(env), env.AUDIO, runId, request);
};
