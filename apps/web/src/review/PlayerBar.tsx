import { createEffect, createSignal, For, Show } from "solid-js";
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
 * becomes the current line.
 */
export function PlayerBar(props: {
  player: Player;
  lines: LineView[];
  current: number;
  follow: boolean;
  onFollow: (follow: boolean) => void;
  onLine: (index: number) => void;
}) {
  const [positionMs, setPositionMs] = createSignal(0);
  let reported = -1;
  const ready = () => props.player.status() === "ready";
  const listening = () => props.player.playing() && props.player.activeKey() === RECORDING_KEY;
  const lengthMs = () => {
    const lastLine = props.lines.at(-1);
    return props.player.lengthMs() ?? (lastLine ? lastLine.endMs - props.player.offsetMs() : 0);
  };

  const update = (event: Event) => {
    const ms = props.player.position();
    setPositionMs(ms);
    // A line's clip starts in the padding before it, which is the previous line's time.
    if (!props.follow || !listening() || (event.currentTarget as HTMLAudioElement).paused) return;
    const index = lineAt(props.lines, ms + props.player.offsetMs());
    if (index < 0 || index === reported) return;
    reported = index;
    props.onLine(index);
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

  const fromLine = () => {
    const line = props.lines[props.current];
    if (line) props.player.playFrom(line.startMs - props.player.offsetMs());
  };

  return (
    <Show when={ready() || props.player.status() === "loading"}>
      <div class="player-bar" aria-label="Recording">
        <button
          type="button"
          class="button small"
          disabled={!ready()}
          onClick={() => (listening() ? props.player.stop() : props.player.playFrom(props.player.position()))}
        >
          {listening() ? "Pause" : "Play"}
        </button>
        <button
          type="button"
          class="button quiet small"
          disabled={!ready()}
          onClick={fromLine}
          title="Play from the selected line"
        >
          From line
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
        <div class="row" role="radiogroup" aria-label="Speed">
          <For each={RATES}>
            {(rate) => (
              <button
                type="button"
                role="radio"
                class="chip"
                aria-checked={props.player.rate() === rate ? "true" : "false"}
                onClick={() => props.player.setRate(rate)}
              >
                {rate}×
              </button>
            )}
          </For>
        </div>
        <label class="row player-follow">
          <input
            type="checkbox"
            checked={props.follow}
            onChange={(event) => props.onFollow(event.currentTarget.checked)}
          />
          Follow
        </label>
      </div>
    </Show>
  );
}
