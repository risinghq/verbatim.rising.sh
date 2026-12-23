import { type Accessor, createEffect, createMemo, createSignal } from "solid-js";
import type { AudioRef } from "../shared/lesson";
import { send } from "./api";
import { clipWindow } from "./clip";
import { playAlone } from "./solo";

type Line = { startMs: number; endMs: number };

export type PlayerStatus = "absent" | "loading" | "ready" | "error";

export type Player = {
  /** The `ref` of the `<audio>` element the page renders. */
  attach: (element: HTMLAudioElement) => void;
  element: Accessor<HTMLAudioElement | undefined>;
  status: Accessor<PlayerStatus>;
  error: Accessor<string | null>;
  playing: Accessor<boolean>;
  /** The clip playing, or the last one played. */
  activeKey: Accessor<string | null>;
  play: (key: string, line: Line) => void;
  /** Plays the recording from a point, in recording ms, to its end, under RECORDING_KEY. */
  playFrom: (recordingMs: number) => void;
  /** Moves the playhead without starting or stopping playback. */
  seek: (recordingMs: number) => void;
  /** The playhead in recording ms. It is not reactive: read it on the element's timeupdate. */
  position: () => number;
  stop: () => void;
  available: (line: Line) => boolean;
  rate: Accessor<number>;
  setRate: (rate: number) => void;
  /** Lesson-clock ms at the recording's start: lesson ms = recording ms + offsetMs. */
  offsetMs: Accessor<number>;
  /** The recording's length, once known. */
  lengthMs: Accessor<number | null>;
};

export const RECORDING_KEY = "recording";

const PROBE_TIMEOUT_MS = 3000;
const PROBE_SECONDS = 1e7;

async function load(node: HTMLAudioElement, source: string, signal: AbortSignal) {
  const response = await send(source, { signal });
  if (!response.ok) throw new Error(`The recording could not be loaded (${response.status}).`);
  const blob = await response.blob();
  signal.throwIfAborted();
  const objectUrl = URL.createObjectURL(blob);
  signal.addEventListener("abort", () => URL.revokeObjectURL(objectUrl));
  node.src = objectUrl;
  node.load();
}

/**
 * Plays padded clips of one recording. The file is fetched once into a blob, so
 * every seek is local. A MediaRecorder WebM has no duration in its header: the
 * player seeks past the end once to make the browser scan it, and clips use the
 * duration stored with the lesson.
 */
export function createPlayer(audio: Accessor<AudioRef | null>): Player {
  const url = createMemo(() => audio()?.url ?? null);
  const offsetMs = createMemo(() => audio()?.offsetMs ?? 0);
  const durationMs = createMemo(() => audio()?.durationMs ?? null);

  const [element, attach] = createSignal<HTMLAudioElement>();
  // These start over with each recording.
  const [status, setStatus] = createSignal<PlayerStatus>(() => (url() === null ? "absent" : "loading"));
  const [error, setError] = createSignal<string | null>(() => (url(), null));
  const [mediaLengthMs, setMediaLengthMs] = createSignal<number | null>(() => (url(), null));
  const [playing, setPlaying] = createSignal(false);
  const [activeKey, setActiveKey] = createSignal<string | null>(null);
  const [rate, setRate] = createSignal(1);

  let stopAt: number | null = null;
  let frame: number | null = null;

  const cancelFrame = () => {
    if (frame !== null) cancelAnimationFrame(frame);
    frame = null;
  };

  const halt = (node: HTMLAudioElement | undefined) => {
    stopAt = null;
    cancelFrame();
    node?.pause();
    setPlaying(false);
  };

  // Either timeupdate or a frame can lag on its own, so both enforce the clip end.
  const enforceEnd = (node: HTMLAudioElement) => {
    if (stopAt !== null && node.currentTime >= stopAt) halt(node);
  };

  const onPause = () => {
    cancelFrame();
    setPlaying(false);
  };

  createEffect(
    () => ({ node: element(), source: url() }),
    ({ node, source }) => {
      if (!node || source === null) return;
      const controller = new AbortController();
      const { signal } = controller;
      let probed = false;

      const ready = () => {
        if (Number.isFinite(node.duration)) setMediaLengthMs(node.duration * 1000);
        setStatus("ready");
      };
      const probeLength = () => {
        probed = true;
        const probe = new AbortController();
        const finish = () => {
          clearTimeout(timer);
          probe.abort();
          if (signal.aborted) return;
          node.currentTime = 0;
          ready();
        };
        const onResolved = () => {
          if (Number.isFinite(node.duration) || node.currentTime > 0) finish();
        };
        const timer = setTimeout(finish, PROBE_TIMEOUT_MS);
        node.addEventListener("durationchange", onResolved, { signal: probe.signal });
        node.addEventListener("seeked", onResolved, { signal: probe.signal });
        node.currentTime = PROBE_SECONDS;
      };

      node.addEventListener(
        "loadedmetadata",
        () => (Number.isFinite(node.duration) || probed ? ready() : probeLength()),
        { signal },
      );
      node.addEventListener("timeupdate", () => enforceEnd(node), { signal });
      node.addEventListener("pause", onPause, { signal });
      node.addEventListener("ended", onPause, { signal });
      node.addEventListener(
        "error",
        () => {
          if (!node.currentSrc) return;
          setStatus("error");
          setError("This browser could not play the recording.");
        },
        { signal },
      );

      load(node, source, signal).catch((cause: unknown) => {
        if (signal.aborted) return;
        setStatus("error");
        setError(cause instanceof Error ? cause.message : "The recording could not be loaded.");
      });

      return () => {
        controller.abort();
        halt(node);
        node.removeAttribute("src");
        node.load();
      };
    },
  );

  // A load resets playbackRate to defaultPlaybackRate, so both are set.
  createEffect(
    () => ({ node: element(), speed: rate() }),
    ({ node, speed }) => {
      if (!node) return;
      node.defaultPlaybackRate = speed;
      node.playbackRate = speed;
    },
  );

  const start = async (key: string, from: number, until: number | null) => {
    const node = element();
    if (!node) return;
    cancelFrame();
    setActiveKey(key);
    stopAt = until;
    node.currentTime = from;
    playAlone(node);
    try {
      await node.play();
    } catch (cause) {
      // A pause or a new recording interrupted the start. Whoever did that owns the state now.
      if (cause instanceof DOMException && cause.name === "AbortError") return;
      stopAt = null;
      setPlaying(false);
      setError(cause instanceof Error ? cause.message : "Playback was blocked.");
      return;
    }
    if (node.paused) return;
    setError(null);
    setPlaying(true);
    const tick = () => {
      enforceEnd(node);
      frame = node.paused ? null : requestAnimationFrame(tick);
    };
    cancelFrame();
    frame = requestAnimationFrame(tick);
  };

  const windowOf = (line: Line) => clipWindow(line, { offsetMs: offsetMs(), durationMs: durationMs() });

  return {
    attach,
    element,
    status,
    error,
    playing,
    activeKey,
    play: (key, line) => {
      if (status() !== "ready") return;
      const clip = windowOf(line);
      if (clip.available) {
        void start(key, clip.start, clip.end);
        return;
      }
      setActiveKey(key);
      halt(element());
    },
    playFrom: (recordingMs) => {
      if (status() === "ready") void start(RECORDING_KEY, Math.max(0, recordingMs) / 1000, null);
    },
    seek: (recordingMs) => {
      const node = element();
      if (node) node.currentTime = Math.max(0, recordingMs) / 1000;
    },
    position: () => (element()?.currentTime ?? 0) * 1000,
    stop: () => halt(element()),
    available: (line) => windowOf(line).available,
    rate,
    setRate,
    offsetMs,
    lengthMs: () => durationMs() ?? mediaLengthMs(),
  };
}
