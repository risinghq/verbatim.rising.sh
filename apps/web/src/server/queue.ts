/** Work the Worker queues for itself on verbatim-jobs. */
export type Job =
  | { kind: "submit-run"; runId: string; origin: string }
  | { kind: "expire-run"; runId: string }
  | { kind: "cancel-prediction"; predictionId: string }
  | { kind: "score-retry"; retryId: string }
  | { kind: "score-practice"; takeId: string }
  | { kind: "collect-tracks"; lessonId: string; recordingId: string }
  | { kind: "collect-mix"; lessonId: string; recordingId: string }
  | TranscribePiece;

export type TranscribePiece = {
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

/** A queue takes at most 100 messages in one sendBatch. */
const MESSAGES_PER_BATCH = 100;

export async function enqueue(env: Env, job: Job, delaySeconds?: number): Promise<void> {
  await env.JOBS.send(job, { delaySeconds });
}

export async function enqueueAll(env: Env, jobs: Job[]): Promise<void> {
  for (let i = 0; i < jobs.length; i += MESSAGES_PER_BATCH) {
    await env.JOBS.sendBatch(jobs.slice(i, i + MESSAGES_PER_BATCH).map((body) => ({ body })));
  }
}
