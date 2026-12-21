/** The recorder captures the call at this rate, in mono. */
export const RATE = 16_000;

/** Voice is judged in 20 ms windows. */
const WINDOW = RATE / 50;

/** A piece of the call ready to transcribe, with the wall clock time its first sample played. */
export type Chunk = { samples: Float32Array; startedAt: number; speaker: string | null };

/**
 * Where pieces are cut. Whisper hears a sentence better than a fragment, so a
 * short piece waits for the next one unless the silence after it runs long.
 * A piece stays under 20 s so its WAV stays under the Worker's 1 MB limit.
 */
export const LIMITS = {
  threshold: 0.01,
  silenceMs: 1_200,
  minMs: 3_000,
  holdMs: 8_000,
  maxMs: 20_000,
  minVoiceMs: 200,
  tailMs: 300,
};

type Limits = typeof LIMITS;

const ms = (samples: number) => (samples / RATE) * 1000;

/**
 * Cuts the call's audio into pieces at pauses and at speaker changes.
 * A piece takes the name of the first speaker who is alone on screen while it
 * plays. A different speaker alone on screen starts a new piece.
 */
export class Chunker {
  #windows: Float32Array[] = [];
  #length = 0;
  #voiced = 0;
  #voiceEnd = 0;
  #silent = 0;
  #startedAt = 0;
  #speaker: string | null = null;

  constructor(
    private readonly emit: (chunk: Chunk) => void,
    private readonly limits: Limits = LIMITS,
  ) {}

  /** Takes a frame that started playing at `at`, with the names shown speaking during it. */
  push(frame: Float32Array, at: number, speakers: readonly string[]) {
    const alone = speakers.length === 1 ? speakers[0]! : null;
    for (let offset = 0; offset < frame.length; offset += WINDOW) {
      this.#take(frame.slice(offset, offset + WINDOW), at + ms(offset), alone);
    }
  }

  /** Sends what is held, unless it holds too little voice to transcribe. */
  flush() {
    if (this.#length > 0 && ms(this.#voiced) >= this.limits.minVoiceMs) {
      const end = Math.min(this.#length, this.#voiceEnd + (this.limits.tailMs / 1000) * RATE);
      const samples = new Float32Array(this.#length);
      let at = 0;
      for (const window of this.#windows) {
        samples.set(window, at);
        at += window.length;
      }
      this.emit({ samples: samples.subarray(0, end), startedAt: this.#startedAt, speaker: this.#speaker });
    }
    this.#windows = [];
    this.#length = this.#voiced = this.#voiceEnd = this.#silent = 0;
    this.#speaker = null;
  }

  /** The wall clock time of the last window loud enough to count as voice. */
  lastVoiceAt = 0;

  #take(window: Float32Array, at: number, alone: string | null) {
    const voiced = rms(window) >= this.limits.threshold;
    if (voiced) this.lastVoiceAt = at;
    if (this.#length === 0 && !voiced) return;
    if (voiced && alone && this.#speaker && alone !== this.#speaker) this.flush();
    if (this.#length === 0) this.#startedAt = at;
    this.#speaker ??= alone;
    this.#windows.push(window);
    this.#length += window.length;
    if (voiced) {
      this.#voiced += window.length;
      this.#voiceEnd = this.#length;
      this.#silent = 0;
    } else {
      this.#silent += window.length;
    }
    if (this.#shouldCut()) this.flush();
  }

  #shouldCut() {
    const { silenceMs, minMs, holdMs, maxMs } = this.limits;
    if (ms(this.#length) >= maxMs) return true;
    const paused = ms(this.#silent) >= silenceMs;
    return paused && (ms(this.#voiceEnd) >= minMs || ms(this.#silent) >= holdMs);
  }
}

function rms(window: Float32Array) {
  let sum = 0;
  for (const sample of window) sum += sample * sample;
  return Math.sqrt(sum / window.length);
}
