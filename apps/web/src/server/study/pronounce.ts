import type { MissedSound } from "../../shared/takes";
import { reason, Unavailable } from "../errors";

/** Missed sounds kept on a score: a few to work on, not every slip. */
const MAX_MISSES = 4;

/** What apps/scorer answers. */
type Report = { score: number; misses: MissedSound[] };

async function askScorer(env: Env, base: string, audio: R2ObjectBody, text: string): Promise<Report> {
  const form = new FormData();
  form.append("file", await audio.blob(), "take");
  form.append("text", text);
  const headers: Record<string, string> =
    env.PRONUNCIATION_KEY && env.PRONUNCIATION_SECRET
      ? { "Modal-Key": env.PRONUNCIATION_KEY, "Modal-Secret": env.PRONUNCIATION_SECRET }
      : {};
  const response = await fetch(`${base.replace(/\/+$/, "")}/score`, {
    method: "POST",
    body: form,
    headers,
  }).catch(() => {
    throw new Unavailable("Could not reach the pronunciation scorer");
  });
  if (response.status === 503) throw new Unavailable("The pronunciation scorer answered 503");
  // The scorer says in words why it cannot score this take.
  if (response.status === 422) {
    const { detail } = (await response.json()) as { detail: unknown };
    if (typeof detail === "string") throw new Error(detail);
  }
  if (!response.ok) throw new Error(`The pronunciation scorer answered ${response.status}`);
  return response.json();
}

export type PronunciationResult =
  | { status: "complete"; score: number; misses: MissedSound[] }
  | { status: "failed"; error: string };

/**
 * The score of one stored take against the text it should say. Throws
 * Unavailable while the scorer cannot take it and attempts remain; any other
 * failure comes back as a failed result.
 */
export async function readPronunciation(
  env: Env,
  base: string,
  audioKey: string,
  expectedText: string,
  lastAttempt: boolean,
): Promise<PronunciationResult> {
  try {
    const audio = await env.AUDIO.get(audioKey);
    if (!audio) throw new Error("That take is no longer stored");
    const { score, misses } = await askScorer(env, base, audio, expectedText);
    return { status: "complete", score, misses: misses.slice(0, MAX_MISSES) };
  } catch (cause) {
    if (cause instanceof Unavailable && !lastAttempt) throw cause;
    return { status: "failed", error: reason(cause, "That take could not be scored") };
  }
}
