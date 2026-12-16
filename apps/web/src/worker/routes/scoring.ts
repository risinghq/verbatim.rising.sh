import { connect } from "../db/client";
import { route } from "../http";
import {
  acceptPrediction,
  authorizeRun,
  SCORING_AUDIO_PATH,
  SCORING_CALLBACK_PATH,
  serveRunAudio,
} from "../scoring";

/** The two URLs Replicate calls for a run. Each carries a run-scoped signed token instead of a session. */
export const scoringRoutes = [
  route("GET", SCORING_AUDIO_PATH, async ({ env, request, url }) => {
    const runId = await authorizeRun(env, url, "audio");
    if (runId instanceof Response) return runId;
    return serveRunAudio(env, connect(env), runId, request);
  }),

  route("POST", SCORING_CALLBACK_PATH, async ({ env, request, url }) => {
    const runId = await authorizeRun(env, url, "callback");
    if (runId instanceof Response) return runId;
    return acceptPrediction(connect(env), env.AUDIO, runId, request);
  }),
];
