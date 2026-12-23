import { reason, Unavailable } from "../errors";

const MODEL = "@cf/openai/whisper-large-v3-turbo";
/**
 * Spanish with an English hint keeps both languages in one transcript. Without
 * a language Whisper picks one per piece and translates the other into it.
 */
const LANGUAGE = "es";
const PROMPT = "Clase de inglés. We switch between English y español in the same lesson.";
/** Below this Whisper's segments were invented: words at a cut, or speech on silence. */
const MIN_AVG_LOGPROB = -1;
/** On a hum Whisper repeats its prompt, less surely than it hears a person say the same words. */
const MIN_PROMPT_LOGPROB = -0.8;

/** A word Whisper heard, in milliseconds after the lesson started. */
export type Word = { text: string; startMs: number; endMs: number };

type WhisperOutput = Ai_Cf_Openai_Whisper_Large_V3_Turbo_Output;

function base64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

function isSpeech(segment: NonNullable<WhisperOutput["segments"]>[number]): boolean {
  const logprob = segment.avg_logprob ?? 0;
  const text = (segment.words ?? []).map((word) => word.word?.trim()).join(" ");
  return logprob >= (PROMPT.startsWith(text) ? MIN_PROMPT_LOGPROB : MIN_AVG_LOGPROB);
}

/** The words Whisper hears in an audio file that starts startMs into the lesson. */
export async function hear(env: Env, file: Uint8Array, startMs: number): Promise<Word[]> {
  const output = await env.AI.run(MODEL, {
    audio: base64(file),
    language: LANGUAGE,
    initial_prompt: PROMPT,
    vad_filter: true,
  }).catch((cause: unknown) => {
    throw new Unavailable(reason(cause, "Whisper failed"));
  });
  return (output.segments ?? [])
    .filter(isSpeech)
    .flatMap((segment) => segment.words ?? [])
    .filter((word) => word.word?.trim() && word.start !== undefined && word.end !== undefined)
    .map((word) => ({
      text: word.word!.trim(),
      startMs: startMs + Math.round(word.start! * 1000),
      endMs: startMs + Math.round(word.end! * 1000),
    }));
}
