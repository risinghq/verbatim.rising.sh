import { Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import Pause from "@lucide/solid/icons/pause";
import Play from "@lucide/solid/icons/play";
import { Button } from "./Button";

/** Plays or pauses one recording. Its children are read beside the icon. */
export function PlayButton(props: {
  playing: boolean;
  /** What it plays, for a screen reader: "take" is read as "Play the take". */
  name: string;
  disabled?: boolean;
  quiet?: boolean;
  onClick: () => void;
  children?: JSX.Element;
}) {
  return (
    <Button
      variant={props.quiet ? "quiet" : undefined}
      disabled={props.disabled}
      aria-label={`${props.playing ? "Pause" : "Play"} the ${props.name}`}
      onClick={() => props.onClick()}
    >
      <Show when={props.playing} fallback={<Play size={14} aria-hidden="true" />}>
        <Pause size={14} aria-hidden="true" />
      </Show>
      {props.children}
    </Button>
  );
}
