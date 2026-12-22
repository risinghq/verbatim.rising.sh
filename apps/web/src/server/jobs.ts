import { connect } from "./db/client";
import { Unavailable } from "./errors";
import { scorePractice } from "./practice";
import { scoreRetry } from "./retries";
import { collectMix, collectTracks } from "./rooms";
import { cancelPrediction, expireRun, submitRun } from "./scoring";
import { transcribePiece } from "./transcribe";

/** Work the Worker queues for itself on verbatim-jobs. */
export type Job =
  | { kind: "submit-run"; runId: string; origin: string }
  | { kind: "expire-run"; runId: string }
  | { kind: "cancel-prediction"; predictionId: string }
  | { kind: "score-retry"; retryId: string }
  | { kind: "score-practice"; takeId: string }
  | { kind: "collect-tracks"; lessonId: string; recordingId: string }
  | { kind: "collect-mix"; lessonId: string; recordingId: string }
  | {
      kind: "transcribe-piece";
      lessonId: string;
      /** The transcript attempt this piece belongs to; see transcribe.ts. */
      runId: string;
      audioKey: string;
      /** The one person on this track, or null for a participant who is not in the lesson. */
      speakerId: string | null;
      /** Where the track starts, in milliseconds after the lesson started. */
      offsetMs: number;
      /** The piece's place among the pieces of every track in the run. */
      index: number;
      count: number;
      /** The recording's bytes before its first cluster. */
      headerBytes: number;
      /** The piece's byte range, which starts at a cluster and overlaps the next piece's. */
      from: number;
      to: number;
      /** The recording time of its first cluster. */
      startMs: number;
      /** The recording times of the seams with its neighbours. It keeps the words between them. */
      keepFromMs?: number;
      keepToMs?: number;
    };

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
