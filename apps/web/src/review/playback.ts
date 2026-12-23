import { type Accessor, createMemo, createSignal, onSettled } from "solid-js";
import type { Review } from "@verbatim/contract";
import { createPlayer, RECORDING_KEY } from "../lib/player";

/** The lesson's recording, the line the reader is on, and whether the page follows the recording. */
export function createPlayback(review: Accessor<Review>, linkedLine: Accessor<string | null>) {
  const lines = () => review().lines;
  const player = createPlayer(() => review().audio);
  const opensOn = createMemo(() =>
    Math.max(
      0,
      lines().findIndex((line) => line.id === linkedLine()),
    ),
  );
  const [current, setCurrent] = createSignal(() => opensOn());
  const [following, setFollowing] = createSignal(true);
  const recordingPlays = () => player.playing() && player.activeKey() === RECORDING_KEY;

  // Scrolling by hand means the reader is looking elsewhere, so the page stops moving under them.
  const letGo = (event: Event) => {
    const onPlayer = event.target instanceof Element && event.target.closest("[data-player]") !== null;
    if (recordingPlays() && !onPlayer) setFollowing(false);
  };
  onSettled(() => {
    window.addEventListener("wheel", letGo, { passive: true });
    window.addEventListener("touchmove", letGo, { passive: true });
    return () => {
      window.removeEventListener("wheel", letGo);
      window.removeEventListener("touchmove", letGo);
    };
  });

  const playOn = (recordingMs: number) => {
    setFollowing(true);
    player.playFrom(recordingMs);
  };

  return {
    player,
    current,
    setCurrent,
    following,
    follow: () => setFollowing(true),
    playOn,
    /** Plays the recording from where it stands, or stops it. */
    toggleRecording: () => {
      if (player.status() !== "ready") return false;
      if (recordingPlays()) player.stop();
      else playOn(player.position());
      return true;
    },
    /** Plays the recording from a line on, or stops at a second press of the line being said. */
    playFromLine: (index: number) => {
      const line = lines()[index];
      if (!line) return;
      const stops = recordingPlays() && index === current();
      setCurrent(index);
      if (stops) player.stop();
      else playOn(line.startMs - player.offsetMs());
    },
    /** Plays the current line alone, or stops it. */
    toggleLine: () => {
      const line = lines()[current()];
      if (!line) return;
      if (player.playing() && player.activeKey() === line.id) player.stop();
      else if (player.status() === "ready" && player.available(line)) player.play(line.id, line);
    },
    move: (by: number) => {
      setFollowing(false);
      setCurrent((index) => Math.max(0, Math.min(lines().length - 1, index + by)));
    },
    /** Goes to a line. False when the transcript no longer has it. */
    goTo: (lineId: string) => {
      const index = lines().findIndex((line) => line.id === lineId);
      if (index < 0) return false;
      setFollowing(false);
      setCurrent(index);
      return true;
    },
  };
}
