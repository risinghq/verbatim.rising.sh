import { createSignal, onCleanup } from "solid-js";
import { microphoneError, openMicrophone, releaseStream } from "../lib/recorder";
import { type PieceSender, type SavePiece, sendPieces } from "./liveLines";

/** What Chrome and Edge accept beyond the options TypeScript knows. */
type SharingOptions = DisplayMediaStreamOptions & {
  systemAudio?: "include" | "exclude";
  selfBrowserSurface?: "include" | "exclude";
};

/** A browser shares audio only along with a picture. Nobody reads the picture, so one frame a second is enough. */
const SHARING: SharingOptions = {
  video: { frameRate: 1 },
  audio: true,
  systemAudio: "include",
  selfBrowserSurface: "exclude",
};

const NO_AUDIO =
  "No audio was shared. In Chrome or Edge on a computer, choose the tab with the call and leave its audio switch on.";

export const NO_SHARING =
  "This browser cannot share a call's audio. Open this page in Chrome or Edge on a computer.";

/** Browsers on phones cannot share a tab. */
export const canShare = () => Boolean(navigator.mediaDevices?.getDisplayMedia);

type Voices = { own: SavePiece; partner: SavePiece };

function sharingError(cause: unknown): string {
  if (cause instanceof DOMException && cause.name === "NotAllowedError") {
    return "Nothing was shared. Try again and choose the tab with the call.";
  }
  return "The call's audio could not be shared. Try again.";
}

/**
 * Hears a call that runs outside this page: the microphone is this person's
 * voice, and the audio they share is the other one's. Each goes to the server
 * on its own, so a line needs no guess at who said it.
 */
export function createCapture(voices: Voices) {
  const [state, setState] = createSignal<"off" | "starting" | "on">("off");
  const [error, setError] = createSignal<string>();
  let streams: MediaStream[] = [];
  let senders: PieceSender[] = [];
  let left = false;

  const stop = () => {
    for (const sender of senders) sender.stop();
    for (const stream of streams) releaseStream(stream);
    senders = [];
    streams = [];
    if (!left) setState("off");
  };

  onCleanup(() => {
    left = true;
    stop();
  });

  const fail = (message: string) => {
    stop();
    if (!left) setError(message);
  };

  const hear = (stream: MediaStream, save: SavePiece) => {
    // The board polls, so new lines need no announcement here.
    const sender = sendPieces(save, () => undefined);
    senders.push(sender);
    sender.use(stream.getAudioTracks()[0]);
  };

  /** Must run from a click: the browser shows its picker only then, so the picker comes before the microphone. */
  const start = async () => {
    if (!canShare()) return fail(NO_SHARING);
    setState("starting");
    setError(undefined);
    let shared: MediaStream;
    try {
      shared = await navigator.mediaDevices.getDisplayMedia(SHARING);
    } catch (cause) {
      return fail(sharingError(cause));
    }
    streams.push(shared);
    const [audio] = shared.getAudioTracks();
    if (!audio) return fail(NO_AUDIO);
    let microphone: MediaStream;
    try {
      microphone = await openMicrophone();
    } catch (cause) {
      return fail(microphoneError(cause));
    }
    streams.push(microphone);
    if (left) return stop();
    if (audio.readyState === "ended") return fail("Sharing stopped. Share the call's audio again.");
    // This fires when the person ends the sharing, closes the tab or unplugs the
    // microphone, not when this page stops the tracks.
    const onEnded = () => {
      void finish().then(() => {
        if (!left) setError("Sharing stopped, so nothing more is transcribed. Share the call's audio again.");
      });
    };
    for (const stream of streams) stream.getAudioTracks()[0]?.addEventListener("ended", onEnded);
    hear(microphone, voices.own);
    hear(shared, voices.partner);
    setState("on");
  };

  /** Sends what was said up to now, then stops. */
  const finish = async () => {
    await Promise.all(senders.map((sender) => sender.flush()));
    stop();
  };

  return { state, error, start: () => void start(), finish };
}
