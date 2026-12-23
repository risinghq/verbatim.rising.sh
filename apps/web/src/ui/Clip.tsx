import { createMemo, createSignal, Show } from "solid-js";
import { formatDuration } from "../lib/format";
import { playAlone } from "../lib/solo";
import styles from "./Clip.module.css";
import { ErrorText } from "./ErrorText";
import { PlayButton } from "./PlayButton";
import { Seek } from "./Seek";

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
  /** No box of its own, where it already sits in one. */
  quiet?: boolean;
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
      <PlayButton quiet={props.quiet} playing={playing()} name={props.name} onClick={() => void toggle()}>
        {props.label}
        <span class="muted tabular">{formatDuration(started() ? positionMs() : props.durationMs)}</span>
      </PlayButton>
      <Show when={started() && props.durationMs >= SEEK_FROM_MS}>
        <Seek
          positionMs={positionMs()}
          lengthMs={props.durationMs}
          name={props.name}
          onSeek={(ms) => {
            setPositionMs(ms);
            if (audio) audio.currentTime = ms / 1000;
          }}
        />
      </Show>
      <ErrorText>{failed() && "This recording could not be played."}</ErrorText>
    </span>
  );
}
