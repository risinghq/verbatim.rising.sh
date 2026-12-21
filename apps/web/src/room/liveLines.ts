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

const loudness = (samples: Float32Array) => {
  let sum = 0;
  for (const sample of samples) sum += sample * sample;
  return Math.sqrt(sum / samples.length);
};

/**
 * Sends this person's microphone to the server in short pieces while the room
 * is open, cut at pauses, so their lines reach the board a few seconds after
 * they say them. Each piece is a whole file from its own recorder. `save`
 * uploads one, and `saved` runs when it adds lines. Returns the stop.
 */
export function startLiveLines(meeting: Meeting, save: SavePiece, saved: () => void): () => void {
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
  // age is taken as each request leaves, which keeps the browser's clock out of it.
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

  const finish = (current: Piece, keep: boolean) => {
    current.recorder.addEventListener(
      "stop",
      () => {
        if (keep) send(new Blob(current.chunks, { type: current.recorder.mimeType }), current.startedAt);
      },
      { once: true },
    );
    if (current.recorder.state !== "inactive") current.recorder.stop();
  };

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

  const cut = () => {
    const current = piece;
    piece = undefined;
    if (current) finish(current, blind() || current.voiceMs >= MIN_VOICE_MS);
    if (!stopped) begin();
  };

  const tick = () => {
    const current = piece;
    if (!current) return;
    const age = Date.now() - current.startedAt;
    if (blind()) {
      if (age >= BLIND_PIECE_MS) cut();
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
    if (age >= MAX_PIECE_MS || (age >= MIN_PIECE_MS && current.quietMs >= PAUSE_MS)) cut();
  };

  const use = (next: MediaStreamTrack | undefined) => {
    if (next === track) return;
    const current = piece;
    piece = undefined;
    if (current) finish(current, current.voiceMs >= MIN_VOICE_MS);
    source?.disconnect();
    source = undefined;
    track = next;
    if (!next) return;
    source = context.createMediaStreamSource(new MediaStream([next]));
    source.connect(analyser);
    begin();
  };

  const onAudio = ({ audioEnabled, audioTrack }: AudioUpdate) => use(audioEnabled ? audioTrack : undefined);
  // Without a gesture on the page the browser keeps audio suspended; the first tap starts it.
  const resume = () => void context.resume();
  meeting.self.on("audioUpdate", onAudio);
  document.addEventListener("pointerdown", resume);
  resume();
  use(meeting.self.audioEnabled ? meeting.self.audioTrack : undefined);
  const timer = setInterval(tick, TICK_MS);

  function stop() {
    if (stopped) return;
    stopped = true;
    clearInterval(timer);
    meeting.self.off("audioUpdate", onAudio);
    document.removeEventListener("pointerdown", resume);
    use(undefined);
    void context.close();
  }
  return stop;
}
