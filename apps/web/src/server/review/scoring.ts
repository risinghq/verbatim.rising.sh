import { and, desc, eq, inArray, isNotNull } from "drizzle-orm";
import type { RunStatus } from "../../shared/analysis";
import { ownLesson, tutorLesson } from "../people/access";
import { normalizeRange } from "./annotations";
import { safeEqualText, sign } from "../crypto";
import { batch, type Db } from "../db/client";
import { annotations, lessons, lines, runs, suggestions } from "../db/schema";
import { conflict, notFound, reason, Refused } from "../errors";
import { enqueue } from "../queue";
import { serveObject } from "../storage";
import type { User } from "../people/users";
import { flagWords, heardWords, type AlignedSegment } from "./whisperx";

const SCORING_CALLBACK_PATH = "/scoring/whisperx";
const SCORING_AUDIO_PATH = "/scoring/audio";

/** Pinned WhisperX version. Recheck its output shape when updating it. */
const WHISPERX_VERSION = "655845d6190ef70573c669245f245892cd039df4b880a1e3a65852c09252f5cc";
const REPLICATE_PREDICTIONS_URL = "https://api.replicate.com/v1/predictions";
/** Replicate's own timeout, which bounds spend on a stalled prediction. */
const REPLICATE_CANCEL_AFTER = "15m";
/** A run whose webhook has not arrived by then is failed. */
const RUN_TIMEOUT_MINUTES = 30;

const ACTIVE: RunStatus[] = ["queued", "transcribing", "scoring"];
const isRunActive = (status: RunStatus) => ACTIVE.includes(status);

type Prediction = { status?: unknown; output?: unknown; error?: unknown };

/** A per-run token. The purpose keeps an audio token from authorizing a callback. */
const runToken = (purpose: "audio" | "callback", runId: string, secret: string) =>
  sign(secret, `${purpose}:${runId}`);

/**
 * Moves a run on from one of the given statuses. A run that already ended
 * stays as it is, so late callbacks and expiry jobs change nothing. Returns
 * whether the run moved.
 */
async function moveRun(
  db: Db,
  runId: string,
  from: RunStatus[],
  fields: Partial<typeof runs.$inferInsert> & { status: RunStatus },
): Promise<boolean> {
  const moved = await db
    .update(runs)
    .set({ ...fields, ...(isRunActive(fields.status) ? {} : { completedAt: Date.now() }) })
    .where(and(eq(runs.id, runId), inArray(runs.status, from)))
    .returning({ id: runs.id });
  return moved.length > 0;
}

const failRun = (db: Db, runId: string, error: string) =>
  moveRun(db, runId, ACTIVE, { status: "failed", error });

/** Starts an analysis of a finished lesson recording. */
export async function startRun(
  env: Env,
  db: Db,
  user: User,
  lessonId: string,
  origin: string,
): Promise<{ id: string }> {
  const lesson = await tutorLesson(db, user, lessonId);
  if (lesson.status !== "ready") throw new Refused("Only a finished lesson can be analysed");
  if (lesson.audioKey === null) throw new Refused("This lesson has no recording to analyse");
  const active = await db
    .select({ id: runs.id })
    .from(runs)
    .where(and(eq(runs.lessonId, lesson.id), inArray(runs.status, ACTIVE)))
    .get();
  if (active) throw conflict("An analysis of this lesson is already running");

  const id = crypto.randomUUID();
  await db
    .insert(runs)
    .values({ id, lessonId: lesson.id, requestedBy: user.id, requestedAt: Date.now(), status: "queued" });
  // The expiry goes first, so a run whose submission never queues still ends.
  await enqueue(env, { kind: "expire-run", runId: id }, RUN_TIMEOUT_MINUTES * 60);
  await enqueue(env, { kind: "submit-run", runId: id, origin });
  return { id };
}

/** Gives up on a run, and stops paying for it if Replicate already has it. */
export async function cancelRun(env: Env, db: Db, user: User, runId: string): Promise<RunStatus> {
  const run = await db.select().from(runs).where(eq(runs.id, runId)).get();
  if (!run) throw notFound("Analysis run not found");
  await tutorLesson(db, user, run.lessonId);
  if (!isRunActive(run.status)) return run.status;
  await failRun(db, run.id, "Canceled");
  if (run.predictionId !== null) {
    await enqueue(env, { kind: "cancel-prediction", predictionId: run.predictionId });
  }
  return "failed";
}

/** Hands the recording to Replicate through a run-scoped URL. */
export async function submitRun(env: Env, db: Db, runId: string, origin: string): Promise<void> {
  const run = await db.select({ status: runs.status }).from(runs).where(eq(runs.id, runId)).get();
  if (run?.status !== "queued") return;

  const token = env.REPLICATE_API_TOKEN;
  const secret = env.SCORING_CALLBACK_SECRET;
  if (!token || !secret) {
    const missing = token ? "SCORING_CALLBACK_SECRET" : "REPLICATE_API_TOKEN";
    await failRun(db, runId, `${missing} is not set on this deployment`);
    return;
  }
  const [audioToken, callbackToken] = await Promise.all([
    runToken("audio", runId, secret),
    runToken("callback", runId, secret),
  ]);

  // Claimed before the call, because Replicate may fetch the audio at once.
  if (!(await moveRun(db, runId, ["queued"], { status: "transcribing" }))) return;
  const created = await createPrediction(token, {
    audioUrl: `${origin}${SCORING_AUDIO_PATH}?run=${runId}&token=${audioToken}`,
    webhook: `${origin}${SCORING_CALLBACK_PATH}?run=${runId}&token=${callbackToken}`,
  });
  if ("error" in created) {
    await failRun(db, runId, created.error);
    return;
  }
  // Without an id the run is still bounded by its expiry.
  if (created.id === null) return;
  const stillOurs = await moveRun(db, runId, ["transcribing"], {
    status: "transcribing",
    predictionId: created.id,
  });
  // The tutor canceled while Replicate was accepting the job.
  if (!stillOurs) await cancelPrediction(env, created.id);
}

async function createPrediction(
  token: string,
  { audioUrl, webhook }: { audioUrl: string; webhook: string },
): Promise<{ id: string | null } | { error: string }> {
  let response: Response;
  try {
    response = await fetch(REPLICATE_PREDICTIONS_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        "Cancel-After": REPLICATE_CANCEL_AFTER,
      },
      body: JSON.stringify({
        version: WHISPERX_VERSION,
        input: {
          audio_file: audioUrl,
          language: "en",
          // Word-level scores need alignment.
          align_output: true,
          // The transcript lines already name their speakers.
          diarization: false,
        },
        webhook,
        webhook_events_filter: ["completed"],
      }),
    });
  } catch (cause) {
    return { error: reason(cause, "Could not reach Replicate") };
  }
  const body = await response.text();
  if (!response.ok) return { error: `Replicate refused the job (${response.status}): ${body.slice(0, 300)}` };
  return { id: predictionIdOf(body) };
}

function predictionIdOf(body: string): string | null {
  try {
    const id = (JSON.parse(body) as { id?: unknown }).id;
    return typeof id === "string" ? id : null;
  } catch {
    return null;
  }
}

/** Best effort, since Replicate's Cancel-After still bounds spend. */
export async function cancelPrediction(env: Env, predictionId: string): Promise<void> {
  if (!env.REPLICATE_API_TOKEN) return;
  await fetch(`${REPLICATE_PREDICTIONS_URL}/${predictionId}/cancel`, {
    method: "POST",
    headers: { Authorization: `Bearer ${env.REPLICATE_API_TOKEN}` },
  }).catch(() => undefined);
}

/** Fails a run whose callback never came. */
export async function expireRun(env: Env, db: Db, runId: string): Promise<void> {
  const run = await db.select().from(runs).where(eq(runs.id, runId)).get();
  if (!run || !isRunActive(run.status)) return;
  const expired = await failRun(
    db,
    runId,
    `The analysis did not report back within ${RUN_TIMEOUT_MINUTES} minutes`,
  );
  if (expired && run.predictionId !== null) await cancelPrediction(env, run.predictionId);
}

/** Checks a run-scoped URL. Returns the run id, or the response to send instead. */
export async function authorizeRun(
  env: Env,
  url: URL,
  purpose: "audio" | "callback",
): Promise<string | Response> {
  const secret = env.SCORING_CALLBACK_SECRET;
  if (!secret) return new Response("scoring-not-configured", { status: 503 });
  const runId = url.searchParams.get("run") ?? "";
  const token = url.searchParams.get("token") ?? "";
  if (runId === "" || token === "" || !safeEqualText(token, await runToken(purpose, runId, secret))) {
    return new Response("unauthorized", { status: 401 });
  }
  return runId;
}

/** The lesson recording, readable only while its run is active. */
export async function serveRunAudio(env: Env, db: Db, runId: string, request: Request): Promise<Response> {
  const target = await db
    .select({ status: runs.status, audioKey: lessons.audioKey })
    .from(runs)
    .innerJoin(lessons, eq(lessons.id, runs.lessonId))
    .where(eq(runs.id, runId))
    .get();
  if (!target || !isRunActive(target.status) || target.audioKey === null) {
    return new Response("not-found", { status: 404 });
  }
  return serveObject(env.AUDIO, target.audioKey, request, "private, no-store");
}

/**
 * Takes Replicate's final prediction. A repeat or late delivery is
 * acknowledged and changes nothing.
 */
export async function acceptPrediction(
  db: Db,
  bucket: R2Bucket,
  runId: string,
  request: Request,
): Promise<Response> {
  const run = await db.select({ id: runs.id }).from(runs).where(eq(runs.id, runId)).get();
  if (!run) return new Response("not-found", { status: 404 });

  let prediction: Prediction;
  try {
    prediction = await request.json();
  } catch {
    return new Response("bad-request", { status: 400 });
  }
  const result = resultOf(prediction);
  if ("error" in result) {
    await failRun(db, runId, result.error);
  } else if (await moveRun(db, runId, ["transcribing"], { status: "scoring" })) {
    await saveResults(db, bucket, runId, result.segments);
  }
  return new Response("ok");
}

function resultOf({ status, output, error }: Prediction): { segments: AlignedSegment[] } | { error: string } {
  if (status !== "succeeded") {
    const detail = typeof error === "string" && error !== "" ? error : "no error was reported";
    return { error: `The transcription ended as "${String(status ?? "unknown")}": ${detail}` };
  }
  if (output === null || typeof output !== "object") {
    return { error: "The transcription finished but returned nothing" };
  }
  const segments = (output as { segments?: unknown }).segments;
  if (!Array.isArray(segments)) return { error: "The analysis returned no aligned segments" };
  return { segments };
}

/** The tutor-editable note stored with a suggestion. */
function suggestionNote(word: string, confidence: number, anchored: boolean): string {
  const percent = Math.round(confidence * 100);
  return anchored
    ? `“${word}” did not come through clearly. Listen back and say what needs work. (Automated flag, model confidence ${percent}%.)`
    : `The recording was unclear around “${word}”. Listen to this line and say what needs work. (Automated flag, model confidence ${percent}%.)`;
}

const spanKey = (span: { lineId: string; charStart: number | null; charEnd: number | null }) =>
  `${span.lineId}:${span.charStart}:${span.charEnd}`;

/** The spans of a lesson that already have a suggestion or a note. */
async function proposedSpans(db: Db, lessonId: string): Promise<Set<string>> {
  const [suggested, noted] = await Promise.all([
    db
      .select({ lineId: suggestions.lineId, charStart: suggestions.charStart, charEnd: suggestions.charEnd })
      .from(suggestions)
      .where(eq(suggestions.lessonId, lessonId)),
    db
      .select({ lineId: annotations.lineId, charStart: annotations.charStart, charEnd: annotations.charEnd })
      .from(annotations)
      .where(eq(annotations.lessonId, lessonId)),
  ]);
  return new Set([...suggested, ...noted].map(spanKey));
}

/** Stores the heard words and the suggestions, then completes the run. */
async function saveResults(
  db: Db,
  bucket: R2Bucket,
  runId: string,
  segments: AlignedSegment[],
): Promise<void> {
  const context = await db
    .select({ lesson: lessons })
    .from(runs)
    .innerJoin(lessons, eq(lessons.id, runs.lessonId))
    .where(eq(runs.id, runId))
    .get();
  if (!context) return;
  const { lesson } = context;
  const audioOffsetMs = lesson.audioOffsetMs ?? 0;
  const [transcript, proposed] = await Promise.all([
    db.select().from(lines).where(eq(lines.lessonId, lesson.id)),
    proposedSpans(db, lesson.id),
  ]);

  const wordsKey = `runs/${runId}/words.json`;
  await bucket.put(wordsKey, JSON.stringify(heardWords(segments, audioOffsetMs)), {
    httpMetadata: { contentType: "application/json" },
  });

  const { flagged, wordsRead } = flagWords({
    segments,
    lines: transcript,
    audioOffsetMs,
    studentId: lesson.studentId,
  });
  const textOf = new Map(transcript.map((line) => [line.id, line.text]));
  const now = Date.now();
  const inserts = [];
  for (const { lineId, word, confidence, charStart, charEnd } of flagged) {
    const range = normalizeRange(textOf.get(lineId)!, charStart, charEnd);
    const key = spanKey({ lineId, ...range });
    if (proposed.has(key)) continue;
    proposed.add(key);
    inserts.push(
      db.insert(suggestions).values({
        id: crypto.randomUUID(),
        lessonId: lesson.id,
        runId,
        lineId,
        note: suggestionNote(word, confidence, range.charStart !== null),
        ...range,
        confidence,
        status: "pending",
        createdAt: now,
      }),
    );
  }
  await batch(db, [
    ...inserts,
    db
      .update(runs)
      .set({ status: "complete", wordsRead, suggestionsCreated: inserts.length, wordsKey, completedAt: now })
      .where(and(eq(runs.id, runId), eq(runs.status, "scoring"))),
  ]);
}

/** A run's heard words, for either member of the lesson. Each run's words never change. */
export async function serveRunWords(
  db: Db,
  bucket: R2Bucket,
  user: User,
  runId: string,
  request: Request,
): Promise<Response> {
  const run = await db.select().from(runs).where(eq(runs.id, runId)).get();
  if (!run) throw notFound("Analysis run not found");
  await ownLesson(db, user, run.lessonId);
  if (run.wordsKey === null) throw notFound("This analysis has no words");
  return serveObject(bucket, run.wordsKey, request, "private, max-age=86400, immutable");
}

/** The words URL of the lesson's latest complete analysis. */
export async function heardWordsUrl(db: Db, lessonId: string): Promise<string | null> {
  const run = await db
    .select({ id: runs.id })
    .from(runs)
    .where(and(eq(runs.lessonId, lessonId), eq(runs.status, "complete"), isNotNull(runs.wordsKey)))
    .orderBy(desc(runs.completedAt))
    .get();
  return run ? `/api/runs/${run.id}/words` : null;
}
