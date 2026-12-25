import type { JSX } from "@solidjs/web";
import { For } from "solid-js";
import { ANNOTATION_TYPES } from "../shared/notes";
import { NOTE_TYPES } from "../lib/labels";
import { Button } from "../ui/Button";
import { Chip, RadioChip } from "../ui/Chip";
import type { InkState } from "./createInk";
import styles from "./InkTools.module.css";

export function DrawButton(props: { ink: InkState }) {
  return <Chip onClick={props.ink.start}>Draw</Chip>;
}

/** What the pen does, shown while drawing in the place of the Draw button. */
export function InkTools(props: { ink: InkState; class?: JSX.ClassValue }) {
  return (
    <div class={["row wrap", styles.tools, props.class]} role="toolbar" aria-label="Draw on the transcript">
      <Button size="small" onClick={props.ink.stop}>
        Done
      </Button>
      <Chip
        class={styles.tool}
        disabled={!props.ink.hasOwn() && props.ink.mode() !== "erase"}
        pressed={props.ink.mode() === "erase"}
        onClick={props.ink.toggleErase}
      >
        Erase
      </Chip>
      <Chip class={styles.tool} disabled={!props.ink.hasOwn()} onClick={props.ink.undo}>
        Undo
      </Chip>
      <div class={["row wrap", styles.colours]} role="radiogroup" aria-label="Ink colour">
        <For each={ANNOTATION_TYPES}>
          {(option) => (
            <RadioChip
              class={styles.tool}
              tone={NOTE_TYPES[option].tone}
              checked={props.ink.mode() === "draw" && props.ink.type() === option}
              title={NOTE_TYPES[option].hint}
              onClick={() => props.ink.pick(option)}
            >
              {NOTE_TYPES[option].label}
            </RadioChip>
          )}
        </For>
      </div>
    </div>
  );
}
