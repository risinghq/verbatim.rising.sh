import { type Accessor, createEffect, createSignal, onCleanup } from "solid-js";

/** WebM/Opus first; Safari records only MP4. */
const MIME_TYPES = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/mp4"];

/** Records speech in the first format this browser supports, small enough to upload. */
export const newRecorder = (stream: MediaStream) =>
  new MediaRecorder(stream, {
    mimeType: MIME_TYPES.find((type) => MediaRecorder.isTypeSupported(type)),
    audioBitsPerSecond: 48_000,
  });

/** A retry is one sentence, so the recorder stops itself after a minute. */
export const MAX_TAKE_MS = 60_000;

export type Take = {
  blob: Blob;
  /** Measured while recording: a MediaRecorder WebM carries no duration. */
  durationMs: number;
  /** An object URL for playback, revoked when the take leaves the screen. */
  url: string;
};

export type Recorder = {
  supported: boolean;
  recording: Accessor<boolean>;
  error: Accessor<string | null>;
  elapsedMs: Accessor<number>;
  take: Accessor<Take | null>;
  /** Starts a take, replacing the last one, or stops the one running. */
  toggle: () => void;
  discard: () => void;
};

export function microphoneError(cause: unknown): string {
  const name = cause instanceof DOMException ? cause.name : "";
  if (name === "NotAllowedError" || name === "SecurityError") {
    return "Microphone access was blocked. Allow it for this site in the address bar, then try again.";
  }
  if (name === "NotFoundError") return "No microphone was found.";
  if (name === "NotReadableError") return "The microphone is busy in another app or tab.";
  return cause instanceof Error ? cause.message : "The microphone could not start.";
}

export const openMicrophone = () =>
  navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  });

export const releaseStream = (stream: MediaStream) => {
  for (const track of stream.getTracks()) track.stop();
};

/** Records one take from the microphone, which ends by itself at `maxMs`. */
export function createRecorder(maxMs: Accessor<number>): Recorder {
  const supported = typeof MediaRecorder !== "undefined" && !!navigator.mediaDevices?.getUserMedia;
  const [recording, setRecording] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);
  const [elapsedMs, setElapsedMs] = createSignal(0);
  const [take, setTake] = createSignal<Take | null>(null);
  let recorder: MediaRecorder | null = null;
  let asking = false;
  let disposed = false;

  createEffect(take, (shown) => {
    if (shown) return () => URL.revokeObjectURL(shown.url);
  });

  const stop = () => {
    if (recorder?.state === "recording") recorder.stop();
  };

  onCleanup(() => {
    disposed = true;
    stop();
  });

  const record = (stream: MediaStream) => {
    const active = newRecorder(stream);
    const chunks: Blob[] = [];
    active.addEventListener("dataavailable", (event) => {
      if (event.data.size > 0) chunks.push(event.data);
    });
    active.addEventListener("stop", () => {
      const durationMs = Math.round(performance.now() - startedAt);
      releaseStream(stream);
      recorder = null;
      if (disposed) return;
      setRecording(false);
      setElapsedMs(durationMs);
      const blob = new Blob(chunks, { type: active.mimeType || "audio/webm" });
      if (blob.size === 0) setError("Nothing was captured. Check which microphone is selected.");
      else setTake({ blob, durationMs, url: URL.createObjectURL(blob) });
    });
    const limitMs = maxMs();
    const startedAt = performance.now();
    active.start();
    recorder = active;
    setRecording(true);
    const tick = () => {
      if (active.state !== "recording") return;
      const elapsed = performance.now() - startedAt;
      setElapsedMs(elapsed);
      if (elapsed >= limitMs) active.stop();
      else requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  };

  const start = async () => {
    if (asking || recorder) return;
    asking = true;
    setError(null);
    setTake(null);
    setElapsedMs(0);
    try {
      const stream = await openMicrophone();
      // The page can close while the browser asks for permission.
      if (disposed) releaseStream(stream);
      else record(stream);
    } catch (cause) {
      setError(microphoneError(cause));
    } finally {
      asking = false;
    }
  };

  return {
    supported,
    recording,
    error,
    elapsedMs,
    take,
    toggle: () => {
      if (recording()) stop();
      else void start();
    },
    discard: () => {
      setTake(null);
      setElapsedMs(0);
      setError(null);
    },
  };
}
