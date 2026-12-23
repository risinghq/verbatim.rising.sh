import { connect } from "./db/client";
import { Unavailable } from "./errors";
import { scorePractice } from "./study/practice";
import type { Job } from "./queue";
import { collectMix, collectTracks } from "./transcript/recordings";
import { scoreRetry } from "./study/retries";
import { cancelPrediction, expireRun, submitRun } from "./review/scoring";
import { transcribePiece } from "./transcript/transcribe";

/** Matches the queue trigger's maxRetries in cloudflare.config.ts. */
const MAX_ATTEMPTS = 10;
/** OpenPronounce on Modal needs about this long to start a cold container, and Whisper to shed load. */
const UNAVAILABLE_RETRY_SECONDS = 30;

async function run(env: Env, job: Job, attempts: number): Promise<void> {
  const db = connect(env);
  const final = attempts >= MAX_ATTEMPTS;
  switch (job.kind) {
    case "submit-run":
      return submitRun(env, db, job.runId, job.origin);
    case "expire-run":
      return expireRun(env, db, job.runId);
    case "cancel-prediction":
      return cancelPrediction(env, job.predictionId);
    case "score-retry":
      return scoreRetry(env, db, job.retryId, final);
    case "score-practice":
      return scorePractice(env, db, job.takeId, final);
    case "collect-tracks":
      return collectTracks(env, db, job.lessonId, job.recordingId, final);
    case "collect-mix":
      return collectMix(env, db, job.lessonId, job.recordingId, final);
    case "transcribe-piece":
      return transcribePiece(env, db, job, final);
  }
}

/**
 * Runs the jobs of a batch side by side, so the pieces of one recording reach
 * Whisper together. An unavailable model retries after a pause; any other
 * throw retries at once, until the queue's attempts run out.
 */
export async function handleJobs(batch: MessageBatch<Job>, env: Env): Promise<void> {
  await Promise.all(
    batch.messages.map(async (message) => {
      try {
        await run(env, message.body, message.attempts);
        message.ack();
      } catch (cause) {
        if (cause instanceof Unavailable) {
          message.retry({ delaySeconds: UNAVAILABLE_RETRY_SECONDS });
        } else {
          console.error(`job ${message.body.kind} failed`, cause);
          message.retry();
        }
      }
    }),
  );
}
