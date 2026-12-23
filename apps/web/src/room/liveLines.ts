import { RequestFailed } from "../lib/api";
import { newRecorder } from "../lib/recorder";

export type Meeting = Awaited<ReturnType<(typeof import("@cloudflare/realtimekit"))["default"]["init"]>>;

/** Uploads a piece that started `agoMs` ago and says how many lines it added. */
export type SavePiece = (piece: Blob, agoMs: number) => Promise<{ lines: number }>;

const TICK_MS = 100;
/** The loudness, as RMS of samples in -1..1, above which a moment counts as speech. */
const SPEECH_LEVEL = 0.01;
/** A piece holds at least this much, so Whisper hears whole phrases. */
const MIN_PIECE_MS = 3_000;
/** A pause this long after speech ends a piece. */
const PAUSE_MS = 600;
/** Someone who talks without a pause still sees lines this often. */
const MAX_PIECE_MS = 20_000;
/** Less speech than this is a cough or a click, and is not sent. */
const MIN_VOICE_MS = 200;
/**
 * A browser that has not let the page start audio cannot measure speech. It
 * cuts pieces on time and sends them all, and Whisper's VAD skips the silence.
 */
const BLIND_PIECE_MS = 8_000;
/** The server takes pieces that started at most a minute ago; a backed-up queue drops older ones. */
const MAX_AGO_MS = 55_000;

type Piece = { recorder: MediaRecorder; startedAt: number; chunks: Blob[]; voiceMs: number; quietMs: number };

type AudioUpdate = { audioEnabled: boolean; audioTrack: MediaStreamTrack };

/** One voice on its way to the server. */
export type PieceSender = {
  /** The track to hear from now on, or none while the voice is muted. */
  use: (track: MediaStreamTrack | undefined) => void;
  /** Sends what was said up to now, waits until every piece has left, and goes on hearing. */
  flush: () => Promise<void>;
  /** Stops at once. Pieces that have not left are dropped. */
  stop: () => void;
};

const loudness = (samples: Float32Array) => {
  let sum = 0;
  for (const sample of samples) sum += sample * sample;
  return Math.sqrt(sum / samples.length);
};

/**
 * Sends one voice to the server in short pieces, cut at pauses, so its lines
 * reach the board a few seconds after they are said. Each piece is a whole
 * file from its own recorder. `save` uploads one, and `saved` runs when it adds
 * lines.
 */
export function sendPieces(save: SavePiece, saved: () => void): PieceSender {
  const context = new AudioContext();
  const analyser = context.createAnalyser();
  analyser.fftSize = 2048;
  // Some browsers only process nodes that reach the output, so the analyser feeds a silent one.
  const mute = context.createGain();
  mute.gain.value = 0;
  analyser.connect(mute).connect(context.destination);
  const samples = new Float32Array(analyser.fftSize);
  const blind = () => context.state !== "running";

  let source: MediaStreamAudioSourceNode | undefined;
  let track: MediaStreamTrack | undefined;
  let piece: Piece | undefined;
  let stopped = false;
  let uploads = Promise.resolve();

  // Pieces go one at a time, so a slow upload does not stack requests. The
  // age is taken as each request leaves.
  const send = (file: Blob, startedAt: number) => {
    uploads = uploads.then(async () => {
      const agoMs = Date.now() - startedAt;
      if (stopped || agoMs > MAX_AGO_MS) return;
      try {
        const result = await save(file, agoMs);
        if (result.lines > 0) saved();
      } catch (error) {
        // The room closed (409) or this person may no longer speak in it (401).
        if (error instanceof RequestFailed && (error.status === 409 || error.status === 401)) stop();
        else console.warn("A live piece was not transcribed", error);
      }
    });
  };

  const finish = (current: Piece, keep: boolean) =>
    new Promise<void>((resolve) => {
      const done = () => {
        if (keep) send(new Blob(current.chunks, { type: current.recorder.mimeType }), current.startedAt);
        resolve();
      };
      // A recorder stops by itself when its track ends, and that event may be past.
      if (current.recorder.state === "inactive") return done();
      current.recorder.addEventListener("stop", done, { once: true });
      current.recorder.stop();
    });

  const begin = () => {
    if (!track || track.readyState === "ended") return;
    const recorder = newRecorder(new MediaStream([track]));
    const next: Piece = { recorder, startedAt: Date.now(), chunks: [], voiceMs: 0, quietMs: 0 };
    recorder.addEventListener("dataavailable", (event) => {
      if (event.data.size > 0) next.chunks.push(event.data);
    });
    recorder.start();
    piece = next;
  };

  /** Ends the current piece, and sends it when someone spoke in it. */
  const close = async () => {
    const current = piece;
    piece = undefined;
    if (current) await finish(current, blind() || current.voiceMs >= MIN_VOICE_MS);
  };

  const cut = async () => {
    const closed = close();
    if (!stopped) begin();
    await closed;
  };

  const tick = () => {
    const current = piece;
    if (!current) return;
    const age = Date.now() - current.startedAt;
    if (blind()) {
      if (age >= BLIND_PIECE_MS) void cut();
      return;
    }
    analyser.getFloatTimeDomainData(samples);
    if (loudness(samples) > SPEECH_LEVEL) {
      current.voiceMs += TICK_MS;
      current.quietMs = 0;
    } else {
      current.quietMs += TICK_MS;
    }
    // A silent piece restarts too, so the next one does not open on a long silence.
    if (age >= MAX_PIECE_MS || (age >= MIN_PIECE_MS && current.quietMs >= PAUSE_MS)) void cut();
  };

  const use = (next: MediaStreamTrack | undefined) => {
    if (next === track || (stopped && next)) return;
    void close();
    source?.disconnect();
    source = undefined;
    track = next;
    if (!next) return;
    source = context.createMediaStreamSource(new MediaStream([next]));
    source.connect(analyser);
    begin();
  };

  const flush = async () => {
    await cut();
    await uploads;
  };

  // Without a gesture on the page the browser keeps audio suspended; the first tap starts it.
  const resume = () => void context.resume();
  document.addEventListener("pointerdown", resume);
  resume();
  const ticker = new Worker(new URL("./ticker.worker.ts", import.meta.url), { type: "module" });
  ticker.addEventListener("message", tick);
  // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a worker's postMessage takes no target origin
  ticker.postMessage(TICK_MS);

  function stop() {
    if (stopped) return;
    stopped = true;
    ticker.terminate();
    document.removeEventListener("pointerdown", resume);
    use(undefined);
    void context.close();
  }
  return { use, flush, stop };
}

/** Sends this person's microphone in our room while it is on. */
export function startLiveLines(
  meeting: Meeting,
  save: SavePiece,
  saved: () => void,
): Pick<PieceSender, "flush" | "stop"> {
  const sender = sendPieces(save, saved);
  const onAudio = ({ audioEnabled, audioTrack }: AudioUpdate) =>
    sender.use(audioEnabled ? audioTrack : undefined);
  meeting.self.on("audioUpdate", onAudio);
  sender.use(meeting.self.audioEnabled ? meeting.self.audioTrack : undefined);
  const stop = () => {
    meeting.self.off("audioUpdate", onAudio);
    sender.stop();
  };
  return { flush: sender.flush, stop };
}
