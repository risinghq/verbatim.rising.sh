import { createMemo, createSignal, Show } from "solid-js";
import { Pause, Play } from "@lucide/solid";
import { formatDuration } from "../lib/format";
import { playAlone } from "../lib/solo";
import { Button } from "./Button";
import styles from "./Clip.module.css";
import { ErrorText } from "./ErrorText";

/** Shorter clips are quicker to play again than to scrub. */
const SEEK_FROM_MS = 15_000;

/**
 * One recording as one button with its length. A long one gets a slider once it
 * starts. The length comes from the caller, since a MediaRecorder WebM has none.
 */
export function Clip(props: {
  src: string;
  durationMs: number;
  /** What it is, for a screen reader: "take" is read as "Play the take". */
  name: string;
  /** Words beside the length, when the place does not say what the clip is. */
  label?: string;
}) {
  let audio: HTMLAudioElement | undefined;
  const [playing, setPlaying] = createSignal(false);
  const [positionMs, setPositionMs] = createSignal(0);
  const [failed, setFailed] = createSignal(false);
  const started = () => playing() || positionMs() > 0;
  // Writing `src` restarts the audio, even with the same address, and a poll brings the same one again.
  const src = createMemo(() => props.src);

  const toggle = async () => {
    if (!audio) return;
    if (!audio.paused) {
      audio.pause();
      return;
    }
    setFailed(false);
    playAlone(audio);
    try {
      await audio.play();
    } catch (cause) {
      // Another clip started before this one could.
      if (!(cause instanceof DOMException && cause.name === "AbortError")) setFailed(true);
    }
  };

  return (
    <span class={styles.clip}>
      <audio
        ref={(element) => {
          audio = element;
        }}
        src={src()}
        preload="none"
        // A new address stops the audio without a pause event.
        onEmptied={() => {
          setPlaying(false);
          setPositionMs(0);
        }}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onTimeUpdate={(event) => setPositionMs(event.currentTarget.currentTime * 1000)}
        onEnded={(event) => {
          event.currentTarget.currentTime = 0;
          setPositionMs(0);
        }}
      />
      <Button aria-label={`${playing() ? "Pause" : "Play"} the ${props.name}`} onClick={() => void toggle()}>
        <Show when={playing()} fallback={<Play size={14} aria-hidden="true" />}>
          <Pause size={14} aria-hidden="true" />
        </Show>
        {props.label}
        <span class="muted tabular">{formatDuration(started() ? positionMs() : props.durationMs)}</span>
      </Button>
      <Show when={started() && props.durationMs >= SEEK_FROM_MS}>
        <input
          type="range"
          class={styles.position}
          min={0}
          max={props.durationMs}
          step={100}
          value={Math.min(positionMs(), props.durationMs)}
          aria-label={`Position in the ${props.name}`}
          onInput={(event) => {
            const ms = Number(event.currentTarget.value);
            setPositionMs(ms);
            if (audio) audio.currentTime = ms / 1000;
          }}
        />
      </Show>
      <ErrorText>{failed() && "This recording could not be played."}</ErrorText>
    </span>
  );
}
