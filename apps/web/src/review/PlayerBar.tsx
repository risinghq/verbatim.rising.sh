import { createEffect, createSignal, Show } from "solid-js";
import type { LineView } from "@verbatim/contract";
import { formatClock } from "../lib/format";
import { RECORDING_KEY, type Player } from "../lib/player";

const RATES = [0.75, 1, 1.25] as const;

/** The line being said at a lesson-clock time: the last one started by then. */
export function lineAt(lines: LineView[], lessonMs: number): number {
  let found = -1;
  for (const [index, line] of lines.entries()) {
    if (line.startMs > lessonMs) break;
    found = index;
  }
  return found;
}

/**
 * Plays the whole recording. It holds its place while the recording loads, so the
 * lines below do not move. While it plays and follow is on, the line being said
 * becomes the current line. The way back to following shows only once it is off.
 */
export function PlayerBar(props: {
  player: Player;
  lines: LineView[];
  follow: boolean;
  onFollow: () => void;
  onPlay: (recordingMs: number) => void;
  onLine: (index: number) => void;
}) {
  const [positionMs, setPositionMs] = createSignal(0);
  const ready = () => props.player.status() === "ready";
  const listening = () => props.player.playing() && props.player.activeKey() === RECORDING_KEY;
  const lengthMs = () => {
    const lastLine = props.lines.at(-1);
    return props.player.lengthMs() ?? (lastLine ? lastLine.endMs - props.player.offsetMs() : 0);
  };
  const nextRate = () => {
    const index = RATES.findIndex((rate) => rate === props.player.rate());
    return RATES[(index + 1) % RATES.length] ?? 1;
  };

  const report = () => {
    const index = lineAt(props.lines, props.player.position() + props.player.offsetMs());
    if (index >= 0) props.onLine(index);
  };
  const update = (event: Event) => {
    setPositionMs(props.player.position());
    // A line's clip starts in the padding before it, which is the previous line's time.
    if (!props.follow || !listening() || (event.currentTarget as HTMLAudioElement).paused) return;
    report();
  };
  createEffect(
    () => (ready() ? props.player.element() : undefined),
    (element) => {
      element?.addEventListener("timeupdate", update);
      element?.addEventListener("seeked", update);
      return () => {
        element?.removeEventListener("timeupdate", update);
        element?.removeEventListener("seeked", update);
      };
    },
  );

  const followAgain = () => {
    props.onFollow();
    report();
  };

  return (
    <Show when={ready() || props.player.status() === "loading"}>
      <div class="player-bar" aria-label="Recording">
        <button
          type="button"
          class="button small"
          disabled={!ready()}
          onClick={() => (listening() ? props.player.stop() : props.onPlay(props.player.position()))}
        >
          {listening() ? "Pause" : "Play"}
        </button>
        <input
          class="grow"
          type="range"
          disabled={!ready()}
          min={0}
          max={Math.max(lengthMs(), 1)}
          step={100}
          value={Math.min(positionMs(), lengthMs())}
          aria-label="Position in the recording"
          onInput={(event) => {
            const ms = Number(event.currentTarget.value);
            setPositionMs(ms);
            props.player.seek(ms);
          }}
        />
        <span class="muted player-time">
          {formatClock(positionMs())} / {formatClock(lengthMs())}
        </span>
        <Show
          when={listening() && !props.follow}
          fallback={
            <button
              type="button"
              class="button quiet small player-rate"
              aria-label={`Speed ${props.player.rate()}×. Change to ${nextRate()}×`}
              onClick={() => props.player.setRate(nextRate())}
            >
              {props.player.rate()}×
            </button>
          }
        >
          <button type="button" class="button small" onClick={followAgain}>
            Follow
          </button>
        </Show>
      </div>
    </Show>
  );
}
